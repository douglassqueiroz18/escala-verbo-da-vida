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
  /** Pastor, Líder e Supervisor têm o mesmo acesso (total). */
  readonly gestor = computed(() => this.tem('administrador', 'pastor', 'lider', 'supervisor'));
  readonly podeCadastrarEvento = computed(() => this.tem('administrador', 'pastor', 'lider', 'supervisor', 'secretaria'));
  readonly podeDefinirCargos = computed(() => this.tem('administrador', 'pastor', 'lider', 'supervisor', 'secretaria'));
  readonly podeGerenciarDepartamentos = computed(() => this.tem('administrador', 'pastor', 'lider', 'supervisor', 'secretaria'));
  /** true se a pessoa é coordenadora ou líder de algum departamento (mesmo com cargo de voluntário). */
  readonly respondePorDepartamento = signal(false);
  readonly acessoCoordenacao = computed(
    () => this.tem('coordenador', 'lider', 'supervisor', 'pastor', 'administrador') || this.respondePorDepartamento(),
  );
  readonly acessoGestao = computed(() => this.tem('administrador', 'lider', 'supervisor', 'pastor', 'secretaria'));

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
    const [{ data, error }, { count }] = await Promise.all([
      this.sb.from('membros').select('*').eq('id', uid).maybeSingle(),
      this.sb.from('departamentos').select('id', { count: 'exact', head: true })
        .or(`coordenador_id.eq.${uid},lider_id.eq.${uid}`),
    ]);
    if (error) {
      // sem internet: usa o último perfil salvo neste aparelho
      const salvo = this.lerPerfil();
      if (salvo?.membro.id === uid) {
        this.membro.set(salvo.membro);
        this.respondePorDepartamento.set(salvo.responde);
      }
      return;
    }
    this.membro.set(data as Membro | null);
    this.respondePorDepartamento.set((count ?? 0) > 0);
    try {
      localStorage.setItem('cache:perfil', JSON.stringify({ membro: data, responde: (count ?? 0) > 0 }));
    } catch { /* ignora */ }
  }

  private lerPerfil(): { membro: Membro; responde: boolean } | null {
    try { return JSON.parse(localStorage.getItem('cache:perfil') ?? 'null'); } catch { return null; }
  }

  /** Sem internet e com a sessão vencida: deixa ver os dados salvos (só leitura). */
  entrarOffline(): boolean {
    if (navigator.onLine) return false;
    const salvo = this.lerPerfil();
    if (!salvo?.membro) return false;
    this.membro.set(salvo.membro);
    this.respondePorDepartamento.set(salvo.responde);
    return true;
  }

  tem(...cargos: Cargo[]): boolean {
    const c = this.cargo();
    return !!c && cargos.includes(c);
  }

  /** Mesma regra da função pode_editar_escala() do banco. */
  podeEditarEscala(dep: Departamento, _membros: Membro[] = []): boolean {
    const eu = this.membro();
    if (!eu) return false;
    return this.gestor() || dep.coordenador_id === eu.id;
  }

  gerenciaDepartamento(_dep: Departamento): boolean {
    return this.podeGerenciarDepartamentos();
  }

  podeEditarEquipe(dep: Departamento): boolean {
    return this.gerenciaDepartamento(dep) || dep.coordenador_id === this.membro()?.id;
  }

  // ---- Autenticação ----
  entrar(email: string, senha: string) {
    return this.sb.auth.signInWithPassword({ email, password: senha });
  }

  cadastrar(nome: string, email: string, senha: string, convite: string | null = null) {
    return this.sb.auth.signUp({
      email,
      password: senha,
      // o convite vai junto: a pessoa entra na equipe já na criação da conta
      options: { data: convite ? { nome, convite } : { nome }, emailRedirectTo: window.location.origin + '/inicio' },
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
    try {
      Object.keys(localStorage).filter((k) => k.startsWith('cache:') || k === 'fila-respostas')
        .forEach((k) => localStorage.removeItem(k));
    } catch { /* ignora */ }
  }
}
