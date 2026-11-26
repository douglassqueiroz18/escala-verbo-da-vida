import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Só entra logado. */
export const logadoGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.aguardar();
  if (auth.sessao()) return true;
  return auth.entrarOffline() ? true : router.parseUrl('/login');
};

/** Tela de login: quem já está logado vai para o início. */
export const visitanteGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.aguardar();
  return auth.sessao() ? router.parseUrl('/inicio') : true;
};

/** Libera a rota conforme o cargo. */
export function cargoGuard(regra: (a: AuthService) => boolean): CanActivateFn {
  return async () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    await auth.aguardar();
    if (!auth.membro()) await auth.carregarMembro();
    if (!auth.membro()) auth.entrarOffline();
    return regra(auth) ? true : router.parseUrl('/inicio');
  };
}
