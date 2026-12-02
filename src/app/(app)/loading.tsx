import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-8">
      <div className="h-10 w-2/3 max-w-md bg-raise" />
      <Skeleton lines={5} />
    </div>
  );
}
