-- EricImmo | Schéma applicatif de production relevé le 15 décembre 2026.
-- Initialisation unique d'une branche Supabase DEV vide, avec le rôle postgres.
-- Vérifier la branche dans SQL Editor et exécuter le fichier entier.
-- Ce fichier remplace, pour cette initialisation, supabase-schema.sql et les
-- migrations historiques déjà incluses. Ne pas les rejouer sur cette base.
-- Prérequis Supabase : Auth, Storage, rôles API. Aucune donnée métier,
-- aucun utilisateur, fichier, secret ou paramètre de service n'est copié.
-- Les trois lignes de storage.buckets définissent les espaces de stockage.
-- En cas de conflit, la transaction échoue sans écraser les tables existantes.
-- Pour un essai à blanc, remplacer le COMMIT final par ROLLBACK.

BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '5s';

DO $check$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p','v','m','f')
  ) THEN
    RAISE EXCEPTION 'Initialisation réservée à une branche DEV dont le schéma public est vide.';
  END IF;
END
$check$;

-- Tables dans l'ordre des colonnes de production. Les références suivent
-- la création de toutes les clés primaires et contraintes uniques.

CREATE TABLE public.agents (
  id uuid NOT NULL,
  email text NOT NULL,
  name text DEFAULT ''::text NOT NULL,
  phone text,
  photo_url text,
  network text,
  bio text,
  created_at timestamp with time zone DEFAULT now(),
  slug text,
  powered_by text DEFAULT 'Powered by SAFTI'::text,
  bio_translations jsonb DEFAULT '{}'::jsonb,
  whatsapp text,
  contact_email text,
  cmi_defaults jsonb,
  CONSTRAINT agents_pkey PRIMARY KEY (id),
  CONSTRAINT agents_slug_key UNIQUE (slug)
);

CREATE TABLE public.buyers (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  agent_id uuid,
  name text NOT NULL,
  email text,
  phone text,
  nationality text,
  birthday date,
  source text,
  property_type text,
  budget_min numeric,
  budget_max numeric,
  bedrooms_min integer,
  district text,
  concelho text,
  freguesia text,
  area_min numeric,
  area_max numeric,
  status text DEFAULT 'cold'::text,
  notes text,
  first_contact date DEFAULT now(),
  last_contact date DEFAULT now(),
  created_at timestamp with time zone DEFAULT now(),
  contact_synced_at timestamp with time zone,
  first_name text,
  last_name text,
  company text,
  CONSTRAINT buyers_pkey PRIMARY KEY (id),
  CONSTRAINT buyers_status_check CHECK ((status = ANY (ARRAY['hot'::text, 'warm'::text, 'cold'::text])))
);

CREATE TABLE public.colleagues (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  agent_id uuid NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  title text,
  agency text,
  phone text,
  email text,
  district text,
  specialty text,
  property_id uuid,
  notes text,
  contact_synced_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now(),
  concelho text,
  CONSTRAINT colleagues_pkey PRIMARY KEY (id)
);

CREATE TABLE public.matches (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  buyer_id uuid,
  property_id uuid,
  buyer_agent_id uuid NOT NULL,
  seller_agent_id uuid NOT NULL,
  score integer NOT NULL,
  status text DEFAULT 'new'::text,
  notified_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT matches_buyer_id_property_id_key UNIQUE (buyer_id, property_id),
  CONSTRAINT matches_pkey PRIMARY KEY (id),
  CONSTRAINT matches_status_check CHECK ((status = ANY (ARRAY['new'::text, 'seen'::text, 'dismissed'::text])))
);

CREATE TABLE public.profiles (
  id uuid NOT NULL,
  powered_by text DEFAULT 'Powered by SAFTI'::text,
  bio text DEFAULT 'Mandataire immobilier spécialisé en Algarve. Propriétés de prestige, investissements locatifs et projets touristiques.'::text,
  CONSTRAINT profiles_pkey PRIMARY KEY (id)
);

CREATE TABLE public.properties (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  agent_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  price numeric NOT NULL,
  type text DEFAULT 'villa'::text NOT NULL,
  status text DEFAULT 'active'::text NOT NULL,
  location text NOT NULL,
  area_bruta_dependente numeric,
  plot numeric,
  bedrooms integer,
  bathrooms integer,
  images text[] DEFAULT '{}'::text[],
  matterport_url text,
  ref text,
  created_at timestamp with time zone DEFAULT now(),
  video_url text,
  translations jsonb DEFAULT '{}'::jsonb,
  area_bruta_privativa numeric,
  area_utile numeric,
  district text,
  concelho text,
  freguesia text,
  is_offmarket boolean DEFAULT false,
  matriz_artigo text,
  conservatoria_registo text,
  conservatoria_numero text,
  certificado_energetico_numero text,
  certificado_energetico_validade date,
  licenca_numero text,
  licenca_data date,
  ano_construcao integer,
  CONSTRAINT properties_pkey PRIMARY KEY (id),
  CONSTRAINT properties_status_check CHECK ((status = ANY (ARRAY['active'::text, 'sold'::text, 'draft'::text]))),
  CONSTRAINT properties_type_check CHECK ((type = ANY (ARRAY['villa'::text, 'apartment'::text, 'land'::text, 'commercial'::text, 'other'::text])))
);

CREATE TABLE public.property_documents (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  property_id uuid,
  agent_id uuid NOT NULL,
  doc_type text NOT NULL,
  file_name text NOT NULL,
  file_url text NOT NULL,
  uploaded_at timestamp with time zone DEFAULT now(),
  mandate_id uuid,
  mime_type text,
  size_bytes bigint,
  extracted jsonb,
  CONSTRAINT property_documents_doc_type_check CHECK ((doc_type = ANY (ARRAY['a_classer'::text, 'cartao_cidadao'::text, 'passaporte'::text, 'bilhete_identidade'::text, 'cartao_contribuinte'::text, 'certidao_comercial'::text, 'caderneta_predial'::text, 'certidao_registo_predial'::text, 'licenca_utilizacao'::text, 'ficha_tecnica'::text, 'planta'::text, 'certificado_energetico'::text, 'procuracao'::text, 'contrato_arrendamento'::text, 'outro'::text]))),
  CONSTRAINT property_documents_pkey PRIMARY KEY (id)
);

CREATE TABLE public.property_mandates (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  property_id uuid,
  agent_id uuid NOT NULL,
  contract_type text DEFAULT 'exclusivo'::text NOT NULL,
  business_type text DEFAULT 'compra'::text NOT NULL,
  owners jsonb DEFAULT '[]'::jsonb NOT NULL,
  price numeric,
  additional_service_fee numeric,
  liens_free boolean DEFAULT true NOT NULL,
  liens_description text,
  commission_type text DEFAULT 'percentage'::text NOT NULL,
  commission_percentage numeric,
  commission_fixed_amount numeric,
  payment_full_at_deed boolean DEFAULT true NOT NULL,
  payment_split_promissory_pct numeric,
  payment_split_deed_pct numeric,
  lister_name text,
  lister_id_doc text,
  lister_nif text,
  lister_phone text,
  lister_email text,
  competent_court text,
  special_conditions text,
  contract_duration_months integer DEFAULT 6 NOT NULL,
  status text DEFAULT 'draft'::text NOT NULL,
  signed_at date,
  created_at timestamp with time zone DEFAULT now(),
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT property_mandates_business_type_check CHECK ((business_type = ANY (ARRAY['compra'::text, 'trespasse'::text, 'arrendamento'::text]))),
  CONSTRAINT property_mandates_commission_type_check CHECK ((commission_type = ANY (ARRAY['percentage'::text, 'fixed'::text]))),
  CONSTRAINT property_mandates_contract_type_check CHECK ((contract_type = ANY (ARRAY['exclusivo'::text, 'semi_exclusivo'::text, 'nao_exclusivo'::text]))),
  CONSTRAINT property_mandates_pkey PRIMARY KEY (id),
  CONSTRAINT property_mandates_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'signed'::text, 'terminated'::text])))
);

-- En production, buyers.agent_id cible profiles. L'inscription crée seulement
-- une ligne dans agents. Prévoir un profil associé pour les tests d'achat.
ALTER TABLE public.agents ADD CONSTRAINT agents_id_fkey
  FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.buyers ADD CONSTRAINT buyers_agent_id_fkey
  FOREIGN KEY (agent_id) REFERENCES public.profiles(id);
ALTER TABLE public.colleagues ADD CONSTRAINT colleagues_agent_id_fkey
  FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;
ALTER TABLE public.colleagues ADD CONSTRAINT colleagues_property_id_fkey
  FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;
ALTER TABLE public.matches ADD CONSTRAINT matches_buyer_agent_id_fkey
  FOREIGN KEY (buyer_agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;
ALTER TABLE public.matches ADD CONSTRAINT matches_buyer_id_fkey
  FOREIGN KEY (buyer_id) REFERENCES public.buyers(id) ON DELETE CASCADE;
ALTER TABLE public.matches ADD CONSTRAINT matches_property_id_fkey
  FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;
ALTER TABLE public.matches ADD CONSTRAINT matches_seller_agent_id_fkey
  FOREIGN KEY (seller_agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey
  FOREIGN KEY (id) REFERENCES auth.users(id);
ALTER TABLE public.properties ADD CONSTRAINT properties_agent_id_fkey
  FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;
ALTER TABLE public.property_documents ADD CONSTRAINT property_documents_agent_id_fkey
  FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;
ALTER TABLE public.property_documents ADD CONSTRAINT property_documents_mandate_id_fkey
  FOREIGN KEY (mandate_id) REFERENCES public.property_mandates(id) ON DELETE CASCADE;
ALTER TABLE public.property_documents ADD CONSTRAINT property_documents_property_id_fkey
  FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;
ALTER TABLE public.property_mandates ADD CONSTRAINT property_mandates_agent_id_fkey
  FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;
ALTER TABLE public.property_mandates ADD CONSTRAINT property_mandates_property_id_fkey
  FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;

CREATE INDEX property_mandates_agent_created_idx ON public.property_mandates USING btree (agent_id, created_at DESC);
CREATE INDEX property_documents_mandate_idx ON public.property_documents USING btree (mandate_id);

-- Déclencheur d'inscription de production.
CREATE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
begin
  insert into public.agents (id, email)
  values (new.id, new.email);
  return new;
end;
$function$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Configuration Storage. Accepter les buckets préexistants uniquement si
-- leur visibilité et leurs restrictions correspondent à la production.
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('property-images', 'property-images', true),
  ('property-documents', 'property-documents', false),
  ('agent-photos', 'agent-photos', true)
ON CONFLICT (id) DO NOTHING;

DO $storage$
BEGIN
  IF (SELECT count(*) FROM storage.buckets
      WHERE id IN ('property-images', 'property-documents', 'agent-photos')
        AND name = id AND public = (id <> 'property-documents')
        AND file_size_limit IS NULL AND allowed_mime_types IS NULL
        AND avif_autodetection IS NOT TRUE) <> 3 THEN
    RAISE EXCEPTION 'Configuration Storage incompatible avec celle de production.';
  END IF;
END
$storage$;

-- Sécurité par ligne sur les huit tables.
ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.colleagues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_mandates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Agent insere son profil" ON public.agents
  AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((auth.uid() = id));

CREATE POLICY "Agent modifie son propre profil" ON public.agents
  AS PERMISSIVE FOR UPDATE TO public
  USING ((auth.uid() = id));

CREATE POLICY "Agents visibles publiquement" ON public.agents
  AS PERMISSIVE FOR SELECT TO public
  USING (true);

CREATE POLICY "Agent manages own buyers" ON public.buyers
  AS PERMISSIVE FOR ALL TO public
  USING ((agent_id = auth.uid()));

CREATE POLICY "agents manage own colleagues" ON public.colleagues
  AS PERMISSIVE FOR ALL TO public
  USING ((agent_id = auth.uid()))
  WITH CHECK ((agent_id = auth.uid()));

CREATE POLICY "agents_see_own_matches" ON public.matches
  AS PERMISSIVE FOR ALL TO public
  USING (((buyer_agent_id = auth.uid()) OR (seller_agent_id = auth.uid())));

CREATE POLICY "Own write" ON public.profiles
  AS PERMISSIVE FOR ALL TO public
  USING ((auth.uid() = id));

CREATE POLICY "Public read" ON public.profiles
  AS PERMISSIVE FOR SELECT TO public
  USING (true);

CREATE POLICY "Agent gère ses propres biens" ON public.properties
  AS PERMISSIVE FOR ALL TO public
  USING ((auth.uid() = agent_id));

CREATE POLICY "Biens actifs et non off-market visibles par tous" ON public.properties
  AS PERMISSIVE FOR SELECT TO public
  USING (((status = 'active'::text) AND (is_offmarket = false)));

CREATE POLICY "Agent gère les documents de ses propres biens" ON public.property_documents
  AS PERMISSIVE FOR ALL TO public
  USING ((auth.uid() = agent_id))
  WITH CHECK ((auth.uid() = agent_id));

CREATE POLICY "Agent gère les mandats de ses propres biens" ON public.property_mandates
  AS PERMISSIVE FOR ALL TO public
  USING ((auth.uid() = agent_id))
  WITH CHECK ((auth.uid() = agent_id));

CREATE POLICY "Agent gère ses propres documents" ON storage.objects
  AS PERMISSIVE FOR ALL TO public
  USING (((bucket_id = 'property-documents'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)))
  WITH CHECK (((bucket_id = 'property-documents'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));

CREATE POLICY "Agents peuvent modifier leur photo" ON storage.objects
  AS PERMISSIVE FOR UPDATE TO public
  USING (((bucket_id = 'agent-photos'::text) AND ((auth.uid())::text = (storage.foldername(name))[2])));

CREATE POLICY "Agents peuvent supprimer leurs images" ON storage.objects
  AS PERMISSIVE FOR DELETE TO public
  USING (((bucket_id = 'property-images'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));

CREATE POLICY "Agents peuvent uploader leur photo" ON storage.objects
  AS PERMISSIVE FOR INSERT TO public
  WITH CHECK (((bucket_id = 'agent-photos'::text) AND ((auth.uid())::text = (storage.foldername(name))[2])));

CREATE POLICY "Agents peuvent uploader" ON storage.objects
  AS PERMISSIVE FOR INSERT TO public
  WITH CHECK (((bucket_id = 'property-images'::text) AND (auth.role() = 'authenticated'::text)));

CREATE POLICY "Images publiques" ON storage.objects
  AS PERMISSIVE FOR SELECT TO public
  USING ((bucket_id = 'property-images'::text));

CREATE POLICY "Photos visibles publiquement" ON storage.objects
  AS PERMISSIVE FOR SELECT TO public
  USING ((bucket_id = 'agent-photos'::text));

-- Événement DDL de production. Supabase peut déjà l'avoir installé.
-- Si le rôle ne peut pas créer cet événement, les huit tables restent
-- protégées. Activer explicitement RLS sur toute nouvelle table.
DO $setup$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NULL THEN
    EXECUTE $ddl$
CREATE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$
$ddl$;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_event_trigger WHERE evtname = 'ensure_rls') THEN
    BEGIN
      CREATE EVENT TRIGGER ensure_rls ON ddl_command_end
        WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
        EXECUTE FUNCTION public.rls_auto_enable();
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE WARNING 'ensure_rls non installé. Activer RLS sur les futures tables.';
    END;
  END IF;
END
$setup$;

-- Privilèges de production sur les seuls objets applicatifs.
GRANT ALL PRIVILEGES ON TABLE
  public.agents,
  public.buyers,
  public.colleagues,
  public.matches,
  public.profiles,
  public.properties,
  public.property_documents,
  public.property_mandates
TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO PUBLIC, anon, authenticated, service_role;

-- Inventaire attendu : 8 tables avec RLS, 139 colonnes, 34 contraintes
-- hors NOT NULL, 12 politiques applicatives et 7 politiques Storage.
SELECT c.relname AS table_name, c.relrowsecurity AS rls,
       (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = c.oid
        AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
       (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
ORDER BY c.relname;

COMMIT;
