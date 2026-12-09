import { useEffect, type ReactNode } from "react";

export function PageHeading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  useEffect(() => { document.title = `${title} | Hocku`; }, [title]);
  return <header className="page-heading">
    <div><h1>{title}</h1><p>{description}</p></div>
    {action}
  </header>;
}
