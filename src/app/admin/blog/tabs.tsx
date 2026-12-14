import { Tabs } from "@/components/admin/page-bits";

export function BlogTabs({ active, counts }: { active: "posts" | "authors" | "categories"; counts?: Partial<Record<"posts" | "authors" | "categories", number>> }) {
  return (
    <Tabs
      active={active}
      className="w-fit"
      tabs={[
        { id: "posts", label: "Posts", href: "/admin/blog", count: counts?.posts },
        { id: "authors", label: "Authors", href: "/admin/blog/authors", count: counts?.authors },
        { id: "categories", label: "Categories", href: "/admin/blog/categories", count: counts?.categories },
      ]}
    />
  );
}
