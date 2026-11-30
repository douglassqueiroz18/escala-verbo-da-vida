import { Routes } from '@angular/router';
import { cargoGuard, logadoGuard, visitanteGuard } from './core/guards';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [visitanteGuard],
    loadComponent: () => import('./pages/login/login').then((m) => m.Login),
  },
  {
    path: 'convite/:codigo',
    loadComponent: () => import('./pages/login/convite').then((m) => m.ConviteEntrada),
  },
  {
    path: 'nova-senha',
    loadComponent: () => import('./pages/login/nova-senha').then((m) => m.NovaSenha),
  },
  {
    path: '',
    canActivate: [logadoGuard],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'inicio' },
      { path: 'inicio', loadComponent: () => import('./pages/inicio/inicio').then((m) => m.Inicio) },
      { path: 'programacao', loadComponent: () => import('./pages/programacao/programacao').then((m) => m.Programacao) },
      { path: 'imprimir', loadComponent: () => import('./pages/imprimir/imprimir').then((m) => m.Imprimir) },
      {
        path: 'montar-mes',
        canActivate: [cargoGuard((a) => a.acessoCoordenacao())],
        loadComponent: () => import('./pages/montar-mes/montar-mes').then((m) => m.MontarMes),
      },
      { path: 'perfil', loadComponent: () => import('./pages/perfil/perfil').then((m) => m.Perfil) },
      { path: 'minhas-escalas', loadComponent: () => import('./pages/minhas-escalas/minhas-escalas').then((m) => m.MinhasEscalas) },
      {
        path: 'montar-escala',
        canActivate: [cargoGuard((a) => a.acessoCoordenacao())],
        loadComponent: () => import('./pages/montar-escala/montar-escala').then((m) => m.MontarEscala),
      },
      {
        path: 'equipe',
        canActivate: [cargoGuard((a) => a.acessoCoordenacao())],
        data: { modo: 'equipe' },
        loadComponent: () => import('./pages/departamentos/departamentos').then((m) => m.Departamentos),
      },
      {
        path: 'eventos',
        canActivate: [cargoGuard((a) => a.acessoGestao())],
        loadComponent: () => import('./pages/eventos/eventos').then((m) => m.Eventos),
      },
      {
        path: 'eventos/novo',
        canActivate: [cargoGuard((a) => a.podeCadastrarEvento())],
        loadComponent: () => import('./pages/eventos/evento-form').then((m) => m.EventoForm),
      },
      {
        path: 'eventos/:id',
        canActivate: [cargoGuard((a) => a.podeCadastrarEvento())],
        loadComponent: () => import('./pages/eventos/evento-form').then((m) => m.EventoForm),
      },
      {
        path: 'departamentos',
        canActivate: [cargoGuard((a) => a.acessoGestao())],
        data: { modo: 'gestao' },
        loadComponent: () => import('./pages/departamentos/departamentos').then((m) => m.Departamentos),
      },
      {
        path: 'indicadores',
        canActivate: [cargoGuard((a) => a.acessoGestao() || a.acessoCoordenacao())],
        loadComponent: () => import('./pages/indicadores/indicadores').then((m) => m.Indicadores),
      },
      {
        path: 'pessoas',
        canActivate: [cargoGuard((a) => a.acessoGestao())],
        loadComponent: () => import('./pages/pessoas/pessoas').then((m) => m.Pessoas),
      },
    ],
  },
  { path: '**', redirectTo: 'inicio' },
];
