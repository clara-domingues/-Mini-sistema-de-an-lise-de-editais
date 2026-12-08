
"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Nav from "@/components/Nav";
import GoNoGo from "@/components/GoNoGo";
import PlanilhaDimensionamento from "@/components/PlanilhaDimensionamento";

type BidDetail = {
  id: string;
  title: string;
  status: string;
  estimated_value: number;
  deadline: string | null;
  file_path?: string | null;
  pdf_url?: string | null;
  client_id?: string | null;
};

type BidDocument = {
  id: string;
  bid_id: string;
  file_name: string;
  file_path: string;
  file_type: string;
  created_at: string;
};

export default function EditalDetailPage() {
  const params = useParams();
  const supabase = createClient();

  const [bid, setBid] = useState<BidDetail | null>(null);
  const [documents, setDocuments] = useState<BidDocument[]>([]);
  const [clientName, setClientName] = useState<string>("Cliente não informado");
  const [loading, setLoading] = useState(true);
  const [documentsError, setDocumentsError] = useState("");

  const rawId = params?.id;
  const editalId = Array.isArray(rawId) ? rawId[0] : rawId;

  useEffect(() => {
    async function fetchBidData() {
      if (!editalId) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setDocumentsError("");

      try {
        const { data: bidData, error } = await supabase
          .from("bids")
          .select("*")
          .eq("id", editalId)
          .single();

        if (error || !bidData) {
          console.error("Erro ao carregar edital:", error);
          setLoading(false);
          return;
        }

        setBid(bidData as BidDetail);

        if (bidData.client_id) {
          const { data: clientData } = await supabase
            .from("clients")
            .select("name")
            .eq("id", bidData.client_id)
            .single();

          if (clientData?.name) {
            setClientName(clientData.name);
          }
        }

        const { data: documentsData, error: documentsFetchError } =
          await supabase
            .from("bid_documents")
            .select("id, bid_id, file_name, file_path, file_type, created_at")
            .eq("bid_id", editalId)
            .order("created_at", { ascending: true });

        if (documentsFetchError) {
          console.error("Erro ao carregar anexos:", documentsFetchError);
          setDocumentsError("Não foi possível carregar os anexos deste edital.");
        } else {
          setDocuments((documentsData || []) as BidDocument[]);
        }
      } catch (err) {
        console.error("Erro inesperado:", err);
      } finally {
        setLoading(false);
      }
    }

    void fetchBidData();
  }, [editalId, supabase]);

  const formatBRL = (val: number) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(val || 0);
  };

  const abrirDocumento = (documentId: string, download = false) => {
    if (!editalId) return;

    const url =
      `/api/editais/${encodeURIComponent(editalId)}/documentos/` +
      `${encodeURIComponent(documentId)}` +
      (download ? "?download=true" : "");

    window.open(url, "_blank", "noopener,noreferrer");
  };

  const abrirPdfPrincipal = () => {
    if (!editalId || !bid) return;

    // O PDF principal é armazenado em bids.file_path.
    // O acesso será feito por uma rota autenticada específica.
    window.open(
      `/api/editais/${encodeURIComponent(editalId)}/documentos/principal`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const formatarTamanhoNome = (nome: string) => {
    const extensao = nome.split(".").pop()?.toUpperCase() || "ARQUIVO";
    return extensao;
  };

  if (loading) {
    return (
      <div className="flex min-h-screen bg-slate-100 dark:bg-slate-950 transition-colors">
        <Nav />
        <main className="flex-1 p-8 font-medium text-slate-500 dark:text-slate-400">
          Carregando detalhes do edital...
        </main>
      </div>
    );
  }

  if (!bid) {
    return (
      <div className="flex min-h-screen bg-slate-100 dark:bg-slate-950 transition-colors">
        <Nav />
        <main className="flex-1 p-8">
          <p className="font-semibold text-red-600 dark:text-red-400">
            Edital não encontrado.
          </p>
          <Link
            href="/editais"
            className="mt-4 inline-block text-blue-600 dark:text-blue-400 hover:underline"
          >
            ← Voltar para a lista
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full bg-slate-100 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 transition-colors">
      <Nav />

      <main className="mx-auto min-w-0 max-w-[1800px] flex-1 space-y-6 p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <Link
            href="/editais"
            className="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            ← Voltar para editais
          </Link>

          <span className="rounded-lg bg-slate-200 dark:bg-slate-800 px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Status: {bid.status.replace(/_/g, " ").toUpperCase()}
          </span>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm transition-colors">
          <span className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            {clientName}
          </span>

          <h1 className="text-2xl font-extrabold text-slate-950 dark:text-white">
            {bid.title}
          </h1>

          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 dark:border-slate-800 pt-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-bold uppercase text-slate-400 dark:text-slate-500">
                Valor Estimado
              </p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                {formatBRL(bid.estimated_value)}
              </p>
            </div>

            <div>
              <p className="text-xs font-bold uppercase text-slate-400 dark:text-slate-500">
                Data Limite / Prazo
              </p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                {bid.deadline
                  ? new Date(bid.deadline).toLocaleDateString("pt-BR")
                  : "Data a definir"}
              </p>
            </div>
          </div>
        </div>

        {/* Documentos do edital */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">
              Documentos do edital
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              PDF principal e arquivos complementares anexados ao cadastro.
            </p>
          </div>

          {bid.file_path || bid.pdf_url ? (
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/30 sm:flex-row sm:items-center">
              <div className="flex min-w-0 items-center gap-3">
                <span className="rounded-lg bg-red-100 px-3 py-2 text-xs font-bold text-red-700 dark:bg-red-950 dark:text-red-300">
                  PDF
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    Documento principal
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Arquivo principal do edital
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={abrirPdfPrincipal}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Visualizar PDF
              </button>
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              Nenhum PDF principal foi anexado a este edital.
            </p>
          )}

          {documentsError ? (
            <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
              {documentsError}
            </p>
          ) : documents.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Nenhum documento complementar cadastrado.
            </p>
          ) : (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
                Anexos ({documents.length})
              </h3>

              {documents.map((document) => (
                <div
                  key={document.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {formatarTamanhoNome(document.file_name)}
                    </span>

                    <div className="min-w-0">
                      <p className="break-all text-sm font-semibold text-slate-900 dark:text-white">
                        {document.file_name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Anexado em{" "}
                        {new Date(document.created_at).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => abrirDocumento(document.id)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Visualizar
                    </button>

                    <button
                      type="button"
                      onClick={() => abrirDocumento(document.id, true)}
                      className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                    >
                      Baixar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Planilha de Dimensionamento Editável */}
        {editalId && <PlanilhaDimensionamento editalId={editalId} />}

        {/* Go/No-Go */}
        {editalId && (
          <GoNoGo
            bidId={editalId}
            habilitacao={{
              juridica: [],
              fiscal: [],
              tecnica: [],
              economica: [],
            }}
            initialChecklist={[]}
            initialDecision={null}
          />
        )}
      </main>
    </div>
  );
}
