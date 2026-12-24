import type { Metadata } from "next"
import { PersonaPage, buildPersonaMetadata } from "@/components/seo/PersonaLanding"

export const revalidate = 300

interface Params {
  country: string
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>
}): Promise<Metadata> {
  return buildPersonaMetadata(params, "families")
}

export default async function FamiliesPage({
  params,
}: {
  params: Promise<Params>
}) {
  return <PersonaPage params={params} slug="families" />
}
