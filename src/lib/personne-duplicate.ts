import { supabase } from './supabase'
import type { CmiData, Owner } from './cmi'

type Identity = { first_name?: string | null; last_name?: string | null; email?: string | null }
type Ask = (identity: string, action: string) => Promise<boolean>
type Role = 'acheteur' | 'vendeur' | 'agent'

export function identityError(error: { code?: string; message: string }) {
  if (error.code === '23505' && error.message.includes('personnes_nom_prenom_email_unique')) {
    return 'Ce nom, ce prénom et cet e-mail sont déjà enregistrés. Vérifiez la saisie ou sélectionnez la personne dans votre portefeuille.'
  }
  if (error.code === '23505' && error.message.includes('agent_personne_unique')) {
    return 'Cette personne est déjà enregistrée comme agent.'
  }
  return error.message
}

// Query at submission time, even if the form has been open for a long time.
export async function confirmedPerson(identity: Identity, role: Role, ask: Ask) {
  const first = identity.first_name?.trim()
  const last = identity.last_name?.trim()
  const email = identity.email?.trim()
  if (!first || !last || !email) return null
  const { data, error } = await supabase.rpc('find_personne', {
    p_first_name:first, p_last_name:last, p_email:email,
  }).maybeSingle<{ personne_id: string; has_agent: boolean }>()
  if (error) throw new Error('Vérification des doublons indisponible. Réessayez avant de poursuivre.')
  if (!data) return null
  if (role === 'agent' && data.has_agent) {
    throw new Error('Cette personne est déjà agent. Retrouvez sa fiche dans votre portefeuille.')
  }
  const action = role === 'acheteur' ? 'cette recherche' : role === 'vendeur' ? 'ce mandat' : 'ce contact agent'
  if (!await ask(`${first} ${last} · ${email}`, action)) throw new Error('Enregistrement annulé. Vérifiez le nom, le prénom et l’e-mail.')
  return data.personne_id
}

// Keep populated identity fields when attaching a seller. The contractual right remains on the role.
export async function resolveSellers(data: CmiData, ask: Ask): Promise<CmiData> {
  const owners: Owner[] = []
  for (const owner of data.owners) {
    const id = owner.personne_id || await confirmedPerson({
      first_name: owner.nome, last_name: owner.apelidos, email: owner.email,
    }, 'vendeur', ask)
    if (id && owners.some(o => o.personne_id === id)) throw new Error('Cette personne figure déjà parmi les vendeurs du mandat.')
    if (!id || owner.personne_id) {
      owners.push(owner)
      continue
    }
    const { data:p, error } = await supabase.from('personnes').select('*').eq('id',id).single()
    if (error || !p) throw new Error('Fiche indisponible. Rechargez le mandat.')
    owners.push({
      ...owner, personne_id:id, nome:p.first_name || (!p.last_name ? p.name : owner.nome),
      apelidos:p.last_name ?? '', email:p.email ?? owner.email, telefone:p.phone ?? owner.telefone,
      civ:p.civility || owner.civ, nascimento:p.birthday || owner.nascimento,
      naturalidade:p.birth_place || owner.naturalidade, pais:p.birth_country || owner.pais,
      nacionalidade:p.nationality || owner.nacionalidade, morada:p.address || owner.morada,
      codigoPostal:p.postal_code || owner.codigoPostal, localidade:p.city || owner.localidade,
      paisMorada:p.country || owner.paisMorada, docTipo:p.document_type || owner.docTipo,
      docNumero:p.document_number || owner.docNumero, docValidade:p.document_expiry || owner.docValidade,
      nif:p.tax_number || owner.nif, estadoCivil:p.marital_status || owner.estadoCivil,
      regimeBens:p.marital_regime || owner.regimeBens,
    })
  }
  return { ...data, owners }
}
