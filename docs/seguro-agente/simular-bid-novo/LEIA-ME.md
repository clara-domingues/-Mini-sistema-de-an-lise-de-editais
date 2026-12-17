# Simular criação de bid novo

Pasta pronta para testar o fluxo **+ Novo Edital ? 1ª análise**.

O BidMaster aceita como **documento principal** (e anexos): **PDF, DOC, DOCX, XLS, XLSX** — o mesmo tipo de pacote que a Seguro recebe no bid.

## Como usar no BidMaster

1. Abra http://localhost:3000/oportunidades
2. Clique em **+ Novo Edital**
3. Título sugerido: `Simulação — Unimed Segurança Patrimonial 2026`
4. Cliente: Unimed Fortaleza (ou cadastre rápido)
5. **Documento principal** (escolha um):
   - Preferido: `anexos/RFP-01-Seguranca-Patrimonial-Unimed-Fortaleza-2026.docx` (RFP real)
   - Alternativa: `PDF-PRINCIPAL-RFP-Seguranca-Patrimonial-Unimed-2026.pdf`
6. **Anexos** (pasta `anexos/`):
   - `RFI-UNIMED-FTZ-2026.xls`
   - `PLANILHA-UNIMED-ABERTA-FINAL-18.09.xlsx` (referência Seguro; opcional na 1ª análise)
   - `RESUMO-FINAL.xlsx` (só para comparar proposta depois)
   - Se o principal for o PDF, anexe também o DOCX da RFP
7. Status: deixe **Análise Inicial**
8. Salvar ? abre a ficha e **já inicia a análise automática** (animação de trabalho)
9. Ao terminar ? resumo do bid + botão **Exportar planilha inicial (.xlsx)**

## Origem

Cópias de `docs/seguro-agente/bids/unimed-seguranca/` (dossiê real Seguro / Unimed).
