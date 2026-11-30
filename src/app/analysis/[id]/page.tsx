import { SolveAnalysis } from "@/components/SolveAnalysis";

export default async function SolveAnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="mx-auto max-w-6xl p-4">
      <SolveAnalysis key={id} id={id} />
    </main>
  );
}
