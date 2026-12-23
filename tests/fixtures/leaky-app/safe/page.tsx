import { requireLearner } from "@/auth";

export default async function Page() {
  await requireLearner();
  return <p>Private</p>;
}
