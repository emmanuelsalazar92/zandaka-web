import { HealthConsole } from "@/components/health-console"

import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Salud de la aplicación",
  robots: { index: false, follow: false },
}

export default function ConsolePage() {
  return <HealthConsole />
}
