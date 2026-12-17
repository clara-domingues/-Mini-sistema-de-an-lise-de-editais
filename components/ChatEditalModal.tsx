"use client";

import ChatEditalPanel from "@/components/ChatEditalPanel";

type ChatEditalModalProps = {
  isOpen: boolean;
  onClose: () => void;
  editalId: string;
  editalTitle: string;
  briefingContext?: string;
};

export default function ChatEditalModal({
  isOpen,
  onClose,
  editalId,
  editalTitle,
  briefingContext,
}: ChatEditalModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div role="dialog" aria-label="Assistente da oportunidade" aria-modal="true" className="flex h-[min(40rem,90dvh)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-xl">
        <ChatEditalPanel
          editalId={editalId}
          editalTitle={editalTitle}
          briefingContext={briefingContext}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
