import Image from "next/image";

const TAMANHO = { sidebar: 40, login: 68, compact: 32, mark: 40 } as const;

type BidMasterBrandProps = {
  variant?: keyof typeof TAMANHO;
  className?: string;
};

export default function BidMasterBrand({ variant = "sidebar", className = "" }: BidMasterBrandProps) {
  const size = TAMANHO[variant];
  const isSidebar = variant === "sidebar";
  const isLogin = variant === "login";
  const isMark = variant === "mark";
  const icon = (
    <Image
      src="/marca/bidmaster-simbolo.png"
      alt={isMark ? "BidMaster AI" : ""}
      width={size}
      height={size}
      className={`shrink-0 ${isMark ? className : ""}`}
      loading="eager"
      unoptimized
    />
  );

  if (isMark) return icon;

  const name = (
    <>
      BidMaster{" "}
      <span className={`ml-[0.18em] align-[0.12em] text-[0.64em] font-bold tracking-[0.08em] ${isSidebar ? "text-brand-soft" : "text-brand-blue dark:text-brand-soft"}`}>
        AI
      </span>
    </>
  );

  if (isLogin) {
    return (
      <div className={`flex flex-col items-center gap-3 ${className}`}>
        {icon}
        <h1 className="text-[2rem] font-[780] leading-none tracking-[-0.055em] text-brand-navy dark:text-white">{name}</h1>
      </div>
    );
  }

  return (
    <div className={`inline-flex min-w-0 items-center gap-2.5 ${className}`}>
      {icon}
      <div className="min-w-0">
        <span className={`block whitespace-nowrap font-[760] leading-none tracking-[-0.05em] ${isSidebar ? "text-[1.0625rem] text-white" : "text-[0.9375rem] text-brand-navy dark:text-white"}`}>
          {name}
        </span>
        {isSidebar ? <span className="mt-1.5 block text-[0.625rem] font-medium leading-tight text-slate-400">Gestão de oportunidades</span> : null}
      </div>
    </div>
  );
}
