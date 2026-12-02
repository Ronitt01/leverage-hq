import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-10">
      <Skeleton lines={2} className="max-w-md" />
      <div className="grid gap-12 lg:grid-cols-[1.5fr_1fr]">
        <Skeleton lines={10} />
        <Skeleton lines={8} />
      </div>
    </div>
  );
}
