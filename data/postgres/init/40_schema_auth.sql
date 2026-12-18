CREATE SCHEMA auth AUTHORIZATION CURRENT_USER;
COMMENT ON SCHEMA auth IS 'Service Auth (bonus) — utilisateurs internes, rôles applicatifs, comptes techniques.';

CREATE TABLE auth.roles (
  role_id     SMALLINT PRIMARY KEY,
  name        VARCHAR(30) NOT NULL UNIQUE CHECK (name ~ '^[a-z_]+$'),
  description VARCHAR(200) NOT NULL,
  can_login_ui BOOLEAN NOT NULL DEFAULT true
);
INSERT INTO auth.roles (role_id, name, description, can_login_ui) VALUES
  (1, 'admin',           'Responsable plateforme : tout lire, tout écrire, gérer les utilisateurs. Actions tracées.', true),
  (2, 'catalog_manager', 'Équipe catalogue : créer/modifier produits et prix, lire les stocks.',                    true),
  (3, 'analyst',         'Équipe BI/marketing : lecture seule (commandes, catalogue, stocks, chiffres du jour).',     true),
  (4, 'logistics',       'Équipe logistique : lire les commandes, lire/mettre à jour stocks et entrepôts.',           true),
  (5, 'service_account', 'Compte technique d''un service : uniquement les appels nécessaires, pas d''accès écran.', false);

CREATE TABLE auth.users (
  user_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         CITEXT NOT NULL UNIQUE CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name     VARCHAR(100) NOT NULL,
  -- le CHECK impose le format bcrypt : un mot de passe en clair est rejeté par la base
  password_hash TEXT NOT NULL CHECK (password_hash ~ '^\$2[aby]\$[0-9]{2}\$.{53}$'),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  failed_logins SMALLINT NOT NULL DEFAULT 0 CHECK (failed_logins >= 0),
  locked_until  TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON COLUMN auth.users.password_hash IS 'bcrypt ($2b$12$...) : le CHECK rejette tout mot de passe stocké en clair.';

CREATE TABLE auth.user_roles (
  user_id    UUID     NOT NULL REFERENCES auth.users (user_id) ON DELETE CASCADE,
  role_id    SMALLINT NOT NULL REFERENCES auth.roles (role_id),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  granted_by UUID REFERENCES auth.users (user_id),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX idx_user_roles_role ON auth.user_roles (role_id);

CREATE TABLE auth.service_accounts (
  client_id     VARCHAR(40) PRIMARY KEY CHECK (client_id ~ '^svc-[a-z-]+$'),
  description   VARCHAR(200) NOT NULL,
  secret_hash   TEXT NOT NULL CHECK (secret_hash ~ '^\$2[aby]\$'),
  scopes        TEXT[] NOT NULL,
  token_ttl_s   INTEGER NOT NULL DEFAULT 300 CHECK (token_ttl_s BETWEEN 30 AND 900),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE auth.refresh_tokens (
  token_hash  CHAR(64) PRIMARY KEY, -- SHA-256 du jeton : jamais stocké en clair
  user_id     UUID NOT NULL REFERENCES auth.users (user_id) ON DELETE CASCADE,
  issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ
);
CREATE INDEX idx_refresh_user ON auth.refresh_tokens (user_id);

CREATE VIEW auth.v_user_roles AS
SELECT u.user_id, u.email, u.full_name, u.is_active,
       array_agg(r.name ORDER BY r.role_id) AS roles
FROM auth.users u
JOIN auth.user_roles ur USING (user_id)
JOIN auth.roles r USING (role_id)
GROUP BY u.user_id;
