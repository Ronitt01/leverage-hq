import { requireMe, isAdmin } from "@/lib/auth";
import { Empty, PageHeader } from "@/components/ui";
import { AdminNav } from "./admin-nav";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const me = await requireMe();
  if (!isAdmin(me)) {
    return <Empty title="Admins only">This area is for club admins. Ask a Super Admin if you need access.</Empty>;
  }
  return (
    <div>
      <PageHeader eyebrow="Club administration" title="Admin" />
      <AdminNav />
      <div className="mt-8">{children}</div>
    </div>
  );
}
