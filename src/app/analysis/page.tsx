import { Suspense } from "react";
import { AnalysisList } from "@/components/AnalysisList";

export default function AnalysisPage() {
  return (
    <main className="mx-auto max-w-6xl p-4">
      <Suspense>
        <AnalysisList />
      </Suspense>
    </main>
  );
}
