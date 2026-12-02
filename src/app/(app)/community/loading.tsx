import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div className="grid gap-8 md:grid-cols-[13rem_1fr]">
      <Skeleton lines={6} className="hidden md:flex" />
      <div>
        <div className="mb-8 h-10 w-48 bg-raise" />
        <Skeleton lines={8} />
      </div>
    </div>
  );
}
