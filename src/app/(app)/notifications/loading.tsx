import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div>
      <div className="mb-8 h-12 w-64 bg-raise" />
      <Skeleton lines={6} />
    </div>
  );
}
