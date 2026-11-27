import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { Culto, EscalaComCulto, STATUS_NOME, TIPOS } from '../../core/models';
import { dataLonga, diaMes, hora, hoje, inicioDoDia, isoDia, semanaCurta, semanaLonga, somarDias } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';
import { EscalaItem } from '../../shared/escala-item';
import { AtivarNotificacoes } from '../../shared/ativar-notificacoes';
import { InstalarService } from '../../core/instalar.service';

import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-inicio',
  imports: [RouterLink, EscalaItem, AtivarNotificacoes, AjudaTela],
  templateUrl: './inicio.html',
  styleUrl: './inicio.scss',
})
export class Inicio implements OnInit {
  protected auth = inject(AuthService);
  private data = inject(DataService);

  protected carregando = signal(true);
  protected erro = signal('');
  protected escalas = signal<EscalaComCulto[]>([]);
  protected semana = signal<Culto[]>([]);
  protected pedidosTroca = signal(0);
  /** true quando a igreja ainda não tem Pastor nem Secretaria */
  protected semAdmin = signal(false);
  protected app = inject(InstalarService);
  protected assumindo = signal(false);

  protected agora = new Date().toISOString();
  protected hojeLongo = dataLonga(new Date());
  protected primeiroNome = computed(() => (this.auth.membro()?.nome ?? '').split(' ')[0]);

  protected futuras = computed(() => this.escalas().filter((e) => e.culto.fim > this.agora));
  protected proxima = computed(() => this.futuras().find((e) => e.status !== 'recusado') ?? null);
  protected pendentes = computed(() => this.futuras().filter((e) => e.status === 'pendente').length);
  protected noMes = computed(() => {
    const mes = hoje().slice(0, 7);
    return this.escalas().filter((e) => isoDia(e.culto.inicio).startsWith(mes) && e.status !== 'recusado').length;
  });
  protected nomeMes = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(new Date());

  protected STATUS_NOME = STATUS_NOME;
  protected hora = hora; protected diaMes = diaMes; protected semanaCurta = semanaCurta; protected semanaLonga = semanaLonga;
  protected tipoNome = (t: string) => TIPOS.find((x) => x.valor === t)?.nome ?? t;

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    const eu = this.auth.membro();
    if (!eu) { await this.auth.carregarMembro(); }
    const id = this.auth.membro()?.id;
    if (!id) return;
    try {
      const h = hoje();
      const [esc, sem, temAdmin] = await Promise.all([
        this.data.minhasEscalas(id),
        this.data.cultosEntre(inicioDoDia(h), inicioDoDia(somarDias(h, 8))),
        this.data.existeAdministrador().catch(() => true),
      ]);
      this.semAdmin.set(!temAdmin);
      this.contarTrocas(id, esc);
      this.escalas.set(esc);
      this.semana.set(sem);
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  private async contarTrocas(eu: string, minhas: EscalaComCulto[]) {
    try {
      const [trocas, equipes] = await Promise.all([this.data.trocasAbertas(), this.data.equipes()]);
      const times = new Set(equipes.filter((x) => x.membro_id === eu).map((x) => x.departamento_id));
      const cultos = new Set(minhas.map((e) => e.culto_id));
      this.pedidosTroca.set(trocas.filter((t) => t.solicitante_id !== eu && (t.substituto_id === eu
        || (!t.substituto_id && times.has(t.escala.departamento_id) && !cultos.has(t.escala.culto_id)))).length);
    } catch { /* sem internet */ }
  }

  async assumir() {
    this.assumindo.set(true);
    try {
      await this.data.assumirAdministracao();
      await this.auth.carregarMembro();
      this.semAdmin.set(false);
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.assumindo.set(false);
    }
  }

  async responder(status: 'confirmado' | 'recusado') {
    const p = this.proxima();
    if (!p) return;
    try {
      const r = await this.data.responderEscala(p.id, status);
      if (r === 'fila') this.erro.set('Sem internet: sua confirmação será enviada quando a conexão voltar.');
      await this.carregar();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }
}
