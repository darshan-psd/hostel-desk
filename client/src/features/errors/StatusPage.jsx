import Logo from '@/components/ui/Logo.jsx';

/** Full-page layout for 403 / 404 style screens. */
export default function StatusPage({ code, icon: Icon, title, message, actions }) {
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 px-4 py-8 sm:px-8">
      <Logo />
      <div className="m-auto max-w-md py-12 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white text-brand-600 shadow-soft ring-1 ring-slate-200">
          <Icon className="size-7" aria-hidden="true" />
        </span>
        <p className="mt-6 text-sm font-semibold uppercase tracking-wider text-brand-600">{code}</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-500">{message}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">{actions}</div>
      </div>
    </div>
  );
}
