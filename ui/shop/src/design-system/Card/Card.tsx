"use client";

import MuiCard from "@mui/material/Card";
import Typography from "@mui/material/Typography";
import NextLink from "next/link";
import * as styles from "./Card.styles";
import type { CardProps } from "./Card.types";

export function Card({
  title,
  subtitle,
  href,
  ariaLabel,
  actions,
  children,
}: CardProps): React.JSX.Element {
  const corps = (
    <div css={styles.body}>
      {title ? (
        <Typography variant="h3" component="h3" sx={{ fontSize: "1rem", fontWeight: 650 }}>
          {title}
        </Typography>
      ) : null}
      {subtitle ? (
        <Typography variant="body2" color="text.secondary">
          {subtitle}
        </Typography>
      ) : null}
      {children}
    </div>
  );

  return (
    <MuiCard css={[styles.root, Boolean(href) && styles.interactive]} elevation={0}>
      {href ? (
        // Le lien enveloppe le corps, pas les actions : un bouton dans les
        // actions resterait sinon imbriqué dans un lien (HTML invalide).
        <NextLink href={href} aria-label={ariaLabel ?? title} css={styles.link}>
          {corps}
        </NextLink>
      ) : (
        corps
      )}
      {actions ? <div css={styles.actions}>{actions}</div> : null}
    </MuiCard>
  );
}
