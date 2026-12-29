import { redirect } from "next/navigation";

/** The schedule is the home page until the dashboard is built. */
export default function Home() {
  redirect("/schedule");
}
