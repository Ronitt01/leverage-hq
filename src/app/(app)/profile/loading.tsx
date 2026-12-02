import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div>
      <div className="mb-8 h-12 w-48 bg-raise" />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <Skeleton lines={7} />
        <Skeleton lines={4} />
      </div>
    </div>
  );
}
