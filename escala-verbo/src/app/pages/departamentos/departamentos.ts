import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { Cargo, Departamento, Funcao, Membro, MembroDepartamento, nomeCargo } from '../../core/models';
import { iniciais } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';

/** Usada em duas rotas: /departamentos (gestão) e /equipe (coordenação). */
import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-departamentos',
  imports: [FormsModule, AjudaTela],
  templateUrl: './departamentos.html',
  styleUrl: './departamentos.scss',
})
export class Departamentos implements OnInit {
  protected auth = inject(AuthService);
  private data = inject(DataService);

  /** vem do "data" da rota */
  readonly modo = input<'gestao' | 'equipe'>('gestao');

  protected deps = signal<Departamento[]>([]);
  protected membros = signal<Membro[]>([]);
  protected funcoes = signal<Funcao[]>([]);
  protected equipes = signal<MembroDepartamento[]>([]);
  protected erro = signal('');
  protected msg = signal('');
  protected carregando = signal(true);

  protected novoNome = '';
  protected novaFuncao: Record<string, string> = {};
  protected novoMembro: Record<string, string> = {};

  protected iniciais = iniciais;
  protected nomeCargo = nomeCargo;
  protected podeCriar = computed(() => this.auth.podeGerenciarDepartamentos());
  protected podeApagar = computed(() => this.auth.podeGerenciarDepartamentos());
  protected ativos = computed(() => this.membros().filter((m) => m.ativo));

  protected lista = computed(() => {
    const todos = this.deps();
    return this.modo() === 'equipe' ? todos.filter((d) => this.auth.podeEditarEquipe(d)) : todos;
  });

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    try {
      const [d, m, f, e] = await Promise.all([
        this.data.departamentos(), this.data.membros(), this.data.funcoes(), this.data.equipes(),
      ]);
      this.deps.set(d); this.membros.set(m); this.funcoes.set(f); this.equipes.set(e);
    } catch (err) {
      this.erro.set(mensagemErro(err));
    } finally {
      this.carregando.set(false);
    }
  }

  funcoesDe(d: Departamento) {
    return this.funcoes().filter((f) => f.departamento_id === d.id);
  }
  equipeDe(d: Departamento) {
    const ids = new Set(this.equipes().filter((e) => e.departamento_id === d.id).map((e) => e.membro_id));
    return this.membros().filter((m) => ids.has(m.id));
  }
  foraDaEquipe(d: Departamento) {
    const ids = new Set(this.equipeDe(d).map((m) => m.id));
    return this.ativos().filter((m) => !ids.has(m.id));
  }

  private async executar(acao: () => Promise<unknown>, sucesso = '') {
    this.erro.set('');
    this.msg.set('');
    try {
      await acao();
      if (sucesso) this.msg.set(sucesso);
      await this.carregar();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  criar() {
    const nome = this.novoNome.trim();
    if (!nome) return;
    const eu = this.auth.membro();
    this.executar(async () => {
      await this.data.criarDepartamento({ nome, lider_id: eu?.cargo === 'lider' ? eu.id : null });
      this.novoNome = '';
    }, `Departamento “${nome}” criado.`);
  }

  salvarCampo(d: Departamento, patch: Partial<Departamento>) {
    this.executar(async () => {
      await this.data.atualizarDepartamento(d.id, patch);
      // Quem pode definir cargos já promove a pessoa escolhida
      const promover = async (id: string | null | undefined, cargo: Cargo) => {
        const m = this.membros().find((x) => x.id === id);
        if (m && m.cargo === 'voluntario' && this.auth.podeDefinirCargos()) await this.data.atualizarMembro(m.id, { cargo });
      };
      await promover(patch.coordenador_id, 'coordenador');
      await promover(patch.lider_id, 'lider');
    });
  }

  excluir(d: Departamento) {
    if (!confirm(`Excluir o departamento ${d.nome}? As escalas dele também serão apagadas.`)) return;
    this.executar(() => this.data.excluirDepartamento(d.id), 'Departamento excluído.');
  }

  addFuncao(d: Departamento) {
    const nome = (this.novaFuncao[d.id] ?? '').trim();
    if (!nome) return;
    this.executar(async () => { await this.data.adicionarFuncao(d.id, nome); this.novaFuncao[d.id] = ''; });
  }
  delFuncao(f: Funcao) {
    this.executar(() => this.data.removerFuncao(f.id));
  }
  /** Link de convite pelo WhatsApp: quem criar conta por ele já entra neste time. */
  async convidar(d: Departamento) {
    this.erro.set(''); this.msg.set('');
    try {
      const codigo = await this.data.criarConvite(d.id);
      const link = `${location.origin}/convite/${codigo}`;
      const texto = `Oi! Você foi convidado(a) para servir na equipe de *${d.nome}* da Verbo da Vida Três Lagoas 🙌\n\nCrie sua conta por este link (vale 7 dias):\n${link}`;
      try { await navigator.clipboard.writeText(link); } catch { /* sem permissão */ }
      window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank');
      this.msg.set(`Link de convite para ${d.nome} copiado: ${link}`);
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  addMembro(d: Departamento) {
    const id = this.novoMembro[d.id];
    if (!id) return;
    this.executar(async () => { await this.data.adicionarNaEquipe(id, d.id); this.novoMembro[d.id] = ''; });
  }
  delMembro(d: Departamento, m: Membro) {
    this.executar(() => this.data.removerDaEquipe(m.id, d.id));
  }
}
