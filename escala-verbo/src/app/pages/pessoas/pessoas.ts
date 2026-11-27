import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { Cargo, CARGOS, Departamento, Membro, MembroDepartamento, nomeCargo } from '../../core/models';
import { iniciais } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';

const COR_CARGO: Record<Cargo, string> = {
  pastor: 'b-evento', supervisor: 'b-culto', lider: 'b-pendente',
  coordenador: 'b-confirmado', voluntario: 'b-neutro', secretaria: 'b-reuniao', administrador: 'b-reuniao',
};

import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-pessoas',
  imports: [FormsModule, AjudaTela],
  templateUrl: './pessoas.html',
  styleUrl: './pessoas.scss',
})
export class Pessoas implements OnInit {
  protected auth = inject(AuthService);
  private data = inject(DataService);

  protected membros = signal<Membro[]>([]);
  protected deps = signal<Departamento[]>([]);
  protected equipes = signal<MembroDepartamento[]>([]);
  protected erro = signal('');
  protected msg = signal('');
  protected busca = signal('');
  protected filtroCargo = signal<Cargo | ''>('');

  protected CARGOS = CARGOS;
  protected hierarquia = CARGOS.filter((c) => c.valor !== 'secretaria' && c.valor !== 'administrador');
  protected COR_CARGO = COR_CARGO;
  protected nomeCargo = nomeCargo;
  protected iniciais = iniciais;

  protected contagem = computed(() => {
    const m = new Map<Cargo, number>();
    for (const x of this.membros()) if (x.ativo) m.set(x.cargo, (m.get(x.cargo) ?? 0) + 1);
    return m;
  });

  protected lista = computed(() => {
    const t = this.busca().trim().toLowerCase();
    const c = this.filtroCargo();
    const ordem = CARGOS.map((x) => x.valor).reverse();
    return this.membros()
      .filter((m) => (!t || m.nome.toLowerCase().includes(t) || m.email.toLowerCase().includes(t)) && (!c || m.cargo === c))
      .sort((a, b) => Number(b.ativo) - Number(a.ativo) || ordem.indexOf(a.cargo) - ordem.indexOf(b.cargo) || a.nome.localeCompare(b.nome));
  });

  /** Quem pode ser superior: alguém acima na hierarquia. */
  superiores(m: Membro): Membro[] {
    const fora = (c: Cargo) => c === 'secretaria' || c === 'administrador';
    const nivel = (c: Cargo) => CARGOS.findIndex((x) => x.valor === c);
    return this.membros().filter((o) => o.id !== m.id && o.ativo && !fora(o.cargo) && nivel(o.cargo) > nivel(m.cargo));
  }

  protected permissoes: { acao: string; v: string[] }[] = [
    { acao: 'Ver programação e as próprias escalas', v: ['sim', 'sim', 'sim', 'sim', 'sim', 'sim', 'sim'] },
    { acao: 'Confirmar presença ou avisar que não pode', v: ['sim', 'sim', 'sim', 'sim', 'sim', 'sim', 'sim'] },
    { acao: 'Montar escala (coordenador: só do seu departamento)', v: ['não', 'sim', 'sim', 'sim', 'sim', 'não', 'sim'] },
    { acao: 'Cadastrar cultos e eventos', v: ['não', 'não', 'sim', 'sim', 'sim', 'sim', 'sim'] },
    { acao: 'Criar departamentos e escolher coordenador', v: ['não', 'não', 'sim', 'sim', 'sim', 'sim', 'sim'] },
    { acao: 'Definir cargos das pessoas', v: ['não', 'não', 'sim', 'sim', 'sim', 'sim', 'sim'] },
  ];

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    try {
      const [m, d, e] = await Promise.all([this.data.membros(), this.data.departamentos(), this.data.equipes()]);
      this.membros.set(m); this.deps.set(d); this.equipes.set(e);
    } catch (err) {
      this.erro.set(mensagemErro(err));
    }
  }

  departamentosDe(m: Membro): string {
    if (m.cargo === 'pastor') return 'Todos';
    const nomes = new Set<string>();
    for (const e of this.equipes()) if (e.membro_id === m.id) nomes.add(this.deps().find((d) => d.id === e.departamento_id)?.nome ?? '');
    for (const d of this.deps()) if (d.coordenador_id === m.id || d.lider_id === m.id) nomes.add(d.nome);
    return [...nomes].filter(Boolean).sort().join(', ') || '—';
  }

  nome(id: string | null) {
    return this.membros().find((m) => m.id === id)?.nome ?? '—';
  }

  async alternarAtivo(m: Membro) {
    const desativar = m.ativo;
    if (desativar && !confirm(`Desativar ${m.nome}? A pessoa sai de todas as escalas futuras e para de receber avisos. Dá para reativar depois.`)) return;
    this.erro.set(''); this.msg.set('');
    try {
      const n = await this.data.definirAtivo(m.id, !m.ativo);
      this.msg.set(desativar
        ? `${m.nome} foi desativado(a)${n ? ` e saiu de ${n} escala(s) futura(s)` : ''}.`
        : `${m.nome} foi reativado(a). Lembre de colocar de volta na equipe e nas escalas.`);
      await this.carregar();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  async atualizar(m: Membro, patch: Partial<Membro>) {
    this.erro.set('');
    try {
      await this.data.atualizarMembro(m.id, patch);
      if (m.id === this.auth.membro()?.id) await this.auth.carregarMembro();
      await this.carregar();
    } catch (e) {
      this.erro.set(mensagemErro(e));
      await this.carregar();
    }
  }
}
