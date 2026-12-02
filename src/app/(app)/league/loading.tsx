import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-10">
      <Skeleton lines={2} className="max-w-md" />
      <div className="grid gap-px border border-line bg-line md:grid-cols-2">
        <div className="bg-night p-6"><Skeleton lines={4} /></div>
        <div className="bg-night p-6"><Skeleton lines={4} /></div>
      </div>
      <Skeleton lines={6} />
    </div>
  );
}
