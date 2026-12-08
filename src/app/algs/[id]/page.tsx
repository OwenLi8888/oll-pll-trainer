import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CaseDetail } from "@/components/CaseDetail";
import { SEED } from "@/lib/state";

export const generateStaticParams = () => SEED.map((c) => ({ id: c.id }));

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!SEED.some((c) => c.id === id)) notFound();
  return (
    // The case page reads the library's filter from the address.
    <Suspense>
      <CaseDetail key={id} id={id} />
    </Suspense>
  );
}
