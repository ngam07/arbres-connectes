import { requireStaff } from "@/lib/auth/dal";

// Tableau de bord — à compléter (issue #2).
export default async function Dashboard() {
  await requireStaff();
  return <div />;
}
