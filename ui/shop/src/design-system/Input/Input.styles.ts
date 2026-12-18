import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  width: 100%;

  .MuiOutlinedInput-root {
    border-radius: ${theme.market.radius}px;
    background-color: ${theme.palette.background.paper};
  }

  .MuiFormHelperText-root {
    margin-left: 2px;
  }
`;
