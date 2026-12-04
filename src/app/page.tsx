import { OpsDashboard } from "@/components/OpsDashboard";
import { getDb } from "@/lib/db/schema";
import { queryOverview } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{
    service?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const db = getDb();
  const initialData = queryOverview(db, {
    service: params.service,
    startDate: params.startDate,
    endDate: params.endDate,
    search: params.search,
  });

  return <OpsDashboard initialData={initialData} />;
}
