import { computed, inject, Injectable, signal } from '@angular/core';
import { Session } from '@supabase/supabase-js';
import { SupabaseService } from './supabase.service';
import { Cargo, Departamento, Membro } from './models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private sb = inject(SupabaseService).client;

  readonly sessao = signal<Session | null>(null);
  readonly membro = signal<Membro | null>(null);
  private readonly pronto: Promise<void>;

  readonly cargo = computed(() => this.membro()?.cargo ?? null);
  readonly podeCadastrarEvento = computed(() => this.tem('lider', 'pastor', 'secretaria'));
  readonly podeDefinirCargos = computed(() => this.tem('pastor', 'secretaria'));
  readonly podeGerenciarDepartamentos = computed(() => this.tem('lider', 'supervisor', 'pastor', 'secretaria'));
  /** true se a pessoa é coordenadora ou líder de algum departamento (mesmo com cargo de voluntário). */
  readonly respondePorDepartamento = signal(false);
  readonly acessoCoordenacao = computed(
    () => this.tem('coordenador', 'lider', 'supervisor', 'pastor') || this.respondePorDepartamento(),
  );
  readonly acessoGestao = computed(() => this.tem('lider', 'supervisor', 'pastor', 'secretaria'));

  constructor() {
    this.pronto = this.iniciar();
    this.sb.auth.onAuthStateChange((evento, sessao) => {
      this.sessao.set(sessao);
      if (!sessao) this.membro.set(null);
      // não chamar o banco dentro do callback (recomendação do Supabase)
      else if (evento === 'SIGNED_IN' || evento === 'USER_UPDATED') setTimeout(() => this.carregarMembro());
    });
  }

  private async iniciar() {
    const { data } = await this.sb.auth.getSession();
    this.sessao.set(data.session);
    if (data.session) await this.carregarMembro();
  }

  aguardar() {
    return this.pronto;
  }

  async carregarMembro() {
    const uid = this.sessao()?.user.id;
    if (!uid) return;
    const [{ data }, { count }] = await Promise.all([
      this.sb.from('membros').select('*').eq('id', uid).maybeSingle(),
      this.sb.from('departamentos').select('id', { count: 'exact', head: true })
        .or(`coordenador_id.eq.${uid},lider_id.eq.${uid}`),
    ]);
    this.membro.set(data as Membro | null);
    this.respondePorDepartamento.set((count ?? 0) > 0);
  }

  tem(...cargos: Cargo[]): boolean {
    const c = this.cargo();
    return !!c && cargos.includes(c);
  }

  /** Mesma regra da função pode_editar_escala() do banco. */
  podeEditarEscala(dep: Departamento, membros: Membro[]): boolean {
    const eu = this.membro();
    if (!eu) return false;
    if (eu.cargo === 'pastor') return true;
    if (dep.coordenador_id === eu.id || dep.lider_id === eu.id) return true;
    if (eu.cargo === 'supervisor') {
      const lider = membros.find((m) => m.id === dep.lider_id);
      return lider?.superior_id === eu.id;
    }
    return false;
  }

  gerenciaDepartamento(dep: Departamento): boolean {
    return this.tem('pastor', 'secretaria', 'supervisor') || dep.lider_id === this.membro()?.id;
  }

  podeEditarEquipe(dep: Departamento): boolean {
    return this.gerenciaDepartamento(dep) || dep.coordenador_id === this.membro()?.id;
  }

  // ---- Autenticação ----
  entrar(email: string, senha: string) {
    return this.sb.auth.signInWithPassword({ email, password: senha });
  }

  cadastrar(nome: string, email: string, senha: string) {
    return this.sb.auth.signUp({
      email,
      password: senha,
      options: { data: { nome }, emailRedirectTo: window.location.origin + '/inicio' },
    });
  }

  entrarComGoogle() {
    return this.sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + '/inicio' },
    });
  }

  esqueciSenha(email: string) {
    return this.sb.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + '/nova-senha',
    });
  }

  definirSenha(senha: string) {
    return this.sb.auth.updateUser({ password: senha });
  }

  async sair() {
    await this.sb.auth.signOut();
    this.membro.set(null);
  }
}
