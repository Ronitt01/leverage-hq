"use client";
import { SectionError } from "@/components/kpe-states";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <SectionError error={error} retry={retry} what="the library" />;
}
