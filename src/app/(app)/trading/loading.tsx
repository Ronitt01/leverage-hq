import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true" aria-label="Loading the Trading Lab">
      <div className="h-10 w-2/3 max-w-md bg-raise" />
      <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-16 bg-raise" />)}
      </div>
      <Skeleton lines={6} />
    </div>
  );
}
