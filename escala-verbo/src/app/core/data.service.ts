import { inject, Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { ConexaoService } from './conexao.service';
import {
  Culto, CultoDepartamento, Departamento, Escala, EscalaComCulto, Funcao,
  Convite, Indisponibilidade, Membro, MembroDepartamento, StatusEscala, TrocaCompleta,
} from './models';

function ok<T>(r: { data: unknown; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data as T;
}

@Injectable({ providedIn: 'root' })
export class DataService {
  private sb = inject(SupabaseService).client;
  private cx = inject(ConexaoService);

  constructor() {
    // Respostas feitas sem internet são enviadas quando a conexão volta
    this.cx.quandoVoltar(() => this.enviarFila());
  }

  // ---------- Pessoas ----------
  async membros(): Promise<Membro[]> {
    return this.cx.comCache('membros', async () => ok(await this.sb.from('membros').select('*').order('nome')));
  }
  async atualizarMembro(id: string, patch: Partial<Membro>) {
    ok(await this.sb.from('membros').update(patch).eq('id', id));
  }
  /** Desativa (tira das escalas futuras) ou reativa. Devolve quantas escalas foram removidas. */
  async definirAtivo(id: string, ativo: boolean): Promise<number> {
    return ok(await this.sb.rpc('definir_ativo', { p_membro: id, p_ativo: ativo }));
  }

  // ---------- Departamentos ----------
  async departamentos(): Promise<Departamento[]> {
    return this.cx.comCache('departamentos', async () => ok(await this.sb.from('departamentos').select('*').order('nome')));
  }
  async criarDepartamento(d: Partial<Departamento>): Promise<Departamento> {
    return ok(await this.sb.from('departamentos').insert(d).select().single());
  }
  async atualizarDepartamento(id: string, patch: Partial<Departamento>) {
    ok(await this.sb.from('departamentos').update(patch).eq('id', id));
  }
  async excluirDepartamento(id: string) {
    ok(await this.sb.from('departamentos').delete().eq('id', id));
  }
  async funcoes(): Promise<Funcao[]> {
    return this.cx.comCache('funcoes', async () => ok(await this.sb.from('funcoes').select('*').order('nome')));
  }
  async adicionarFuncao(departamento_id: string, nome: string) {
    ok(await this.sb.from('funcoes').insert({ departamento_id, nome }));
  }
  async removerFuncao(id: string) {
    ok(await this.sb.from('funcoes').delete().eq('id', id));
  }
  async equipes(): Promise<MembroDepartamento[]> {
    return this.cx.comCache('equipes', async () => ok(await this.sb.from('membro_departamentos').select('*')));
  }
  async adicionarNaEquipe(membro_id: string, departamento_id: string) {
    ok(await this.sb.from('membro_departamentos').insert({ membro_id, departamento_id }));
  }
  async removerDaEquipe(membro_id: string, departamento_id: string) {
    ok(await this.sb.from('membro_departamentos').delete().eq('membro_id', membro_id).eq('departamento_id', departamento_id));
  }

  // ---------- Cultos e eventos ----------
  async cultosEntre(de: string, ate: string): Promise<Culto[]> {
    try {
      const lista = ok<Culto[]>(await this.sb.from('cultos').select('*').gte('inicio', de).lt('inicio', ate).order('inicio'));
      // guarda todos os cultos já vistos, para mostrar sem internet
      const todos = new Map((this.cx.ler<Culto[]>('cultos')?.dados ?? []).map((c) => [c.id, c]));
      lista.forEach((c) => todos.set(c.id, c));
      this.cx.salvar('cultos', [...todos.values()].filter((c) => c.fim > new Date(Date.now() - 90 * 864e5).toISOString()));
      return lista;
    } catch (e) {
      const salvo = this.cx.ehErroDeRede(e) ? this.cx.ler<Culto[]>('cultos') : null;
      if (!salvo) throw e;
      this.cx.online.set(false);
      this.cx.dadosDe.set(salvo.em);
      return salvo.dados.filter((c) => c.inicio >= de && c.inicio < ate).sort((a, b) => a.inicio.localeCompare(b.inicio));
    }
  }
  async culto(id: string): Promise<Culto | null> {
    try {
      return ok(await this.sb.from('cultos').select('*').eq('id', id).maybeSingle());
    } catch (e) {
      const salvo = this.cx.ehErroDeRede(e) ? this.cx.ler<Culto[]>('cultos') : null;
      if (!salvo) throw e;
      return salvo.dados.find((c) => c.id === id) ?? null;
    }
  }
  /** Cultos cujo horário se sobrepõe ao intervalo informado. */
  async cultosSobrepostos(inicio: string, fim: string): Promise<Culto[]> {
    return ok(await this.sb.from('cultos').select('*').lt('inicio', fim).gt('fim', inicio));
  }
  async cultoDepartamentos(cultoIds: string[]): Promise<CultoDepartamento[]> {
    if (!cultoIds.length) return [];
    return this.cx.comCache('cd:' + [...cultoIds].sort().join(','), async () =>
      ok(await this.sb.from('culto_departamentos').select('*').in('culto_id', cultoIds)));
  }
  async salvarCulto(c: Partial<Culto>, deps: { departamento_id: string; vagas: number }[]): Promise<string> {
    let id = c.id;
    if (id) {
      ok(await this.sb.from('cultos').update(c).eq('id', id));
    } else {
      const novo = ok<Culto>(await this.sb.from('cultos').insert(c).select().single());
      id = novo.id;
    }
    ok(await this.sb.from('culto_departamentos').delete().eq('culto_id', id));
    if (deps.length) {
      ok(await this.sb.from('culto_departamentos').insert(deps.map((d) => ({ ...d, culto_id: id }))));
    }
    return id!;
  }
  async excluirCulto(id: string) {
    ok(await this.sb.from('cultos').delete().eq('id', id));
  }
  async gerarCultosPadrao(de: string, ate: string): Promise<number> {
    return ok(await this.sb.rpc('gerar_cultos_padrao', { de, ate }));
  }

  // ---------- Escalas ----------
  async escalasDosCultos(cultoIds: string[]): Promise<Escala[]> {
    if (!cultoIds.length) return [];
    return this.cx.comCache('esc:' + [...cultoIds].sort().join(','), async () =>
      ok(await this.sb.from('escalas').select('*').in('culto_id', cultoIds)));
  }
  async minhasEscalas(membroId: string): Promise<EscalaComCulto[]> {
    const lista = await this.cx.comCache('minhas:' + membroId, async () =>
      ok<EscalaComCulto[]>(
        await this.sb.from('escalas').select('*, culto:cultos(*), departamento:departamentos(nome)').eq('membro_id', membroId),
      ));
    // aplica as respostas que ainda estão na fila (feitas sem internet)
    const fila = new Map(this.cx.fila().map((f) => [f.id, f]));
    return lista
      .map((e) => (fila.has(e.id) ? { ...e, status: fila.get(e.id)!.status, motivo_recusa: fila.get(e.id)!.motivo } : e))
      .sort((a, b) => a.culto.inicio.localeCompare(b.culto.inicio));
  }
  async adicionarEscala(e: Omit<Escala, 'id' | 'status' | 'motivo_recusa'>) {
    ok(await this.sb.from('escalas').insert(e));
  }
  async removerEscala(id: string) {
    ok(await this.sb.from('escalas').delete().eq('id', id));
  }
  /** Devolve 'fila' quando está sem internet: a resposta é enviada quando a conexão voltar. */
  async responderEscala(id: string, status: StatusEscala, motivo: string | null = null): Promise<'ok' | 'fila'> {
    try {
      ok(await this.sb.from('escalas').update({ status, motivo_recusa: motivo }).eq('id', id));
      this.cx.tirarDaFila(id);
      return 'ok';
    } catch (e) {
      if (this.cx.ehErroDeRede(e) && status !== 'pendente') {
        this.cx.enfileirar({ id, status, motivo });
        this.cx.online.set(false);
        return 'fila';
      }
      throw e;
    }
  }

  /** Envia as respostas guardadas sem internet. */
  async enviarFila() {
    for (const r of this.cx.fila()) {
      try {
        ok(await this.sb.from('escalas').update({ status: r.status, motivo_recusa: r.motivo }).eq('id', r.id));
        this.cx.tirarDaFila(r.id);
      } catch (e) {
        if (this.cx.ehErroDeRede(e)) return; // ainda sem internet
        this.cx.tirarDaFila(r.id); // escala apagada ou sem permissão: descarta
      }
    }
  }

  // ---------- Convites ----------
  async criarConvite(departamentoId: string): Promise<string> {
    return ok(await this.sb.rpc('criar_convite', { p_departamento: departamentoId }));
  }
  async convitesAtivos(): Promise<Convite[]> {
    return ok(await this.sb.from('convites').select('*').eq('ativo', true).gt('expira_em', new Date().toISOString()));
  }
  async cancelarConvite(id: string) {
    ok(await this.sb.rpc('cancelar_convite', { p_id: id }));
  }
  async infoConvite(codigo: string): Promise<{ time_nome: string; valido: boolean } | null> {
    const l = ok<{ time_nome: string; valido: boolean }[]>(await this.sb.rpc('info_convite', { p_codigo: codigo }));
    return l[0] ?? null;
  }
  async usarConvite(codigo: string): Promise<string> {
    return ok(await this.sb.rpc('usar_convite', { p_codigo: codigo }));
  }

  // ---------- Trocas ----------
  async trocasAbertas(): Promise<TrocaCompleta[]> {
    return this.cx.comCache('trocas', async () => ok<TrocaCompleta[]>(await this.sb.from('trocas')
      .select('*, escala:escalas(*, culto:cultos(*), departamento:departamentos(nome)), solicitante:membros!solicitante_id(nome)')
      .eq('status', 'aberta')))
      .then((l) => l.filter((t) => t.escala && t.escala.culto.inicio > new Date().toISOString())
        .sort((a, b) => a.escala.culto.inicio.localeCompare(b.escala.culto.inicio)));
  }
  async pedirTroca(escalaId: string, substitutoId: string | null, mensagem: string) {
    ok(await this.sb.rpc('pedir_troca', { p_escala: escalaId, p_substituto: substitutoId, p_mensagem: mensagem || null }));
  }
  async aceitarTroca(id: string) {
    ok(await this.sb.rpc('aceitar_troca', { p_troca: id }));
  }
  async recusarTroca(id: string) {
    ok(await this.sb.rpc('recusar_troca', { p_troca: id }));
  }
  async cancelarTroca(id: string) {
    ok(await this.sb.rpc('cancelar_troca', { p_troca: id }));
  }

  // ---------- Primeiro acesso ----------
  async existeAdministrador(): Promise<boolean> {
    return ok(await this.sb.rpc('existe_administrador'));
  }
  async assumirAdministracao() {
    ok(await this.sb.rpc('assumir_administracao'));
  }

  // ---------- Indisponibilidades ----------
  async minhasIndisponibilidades(membroId: string): Promise<Indisponibilidade[]> {
    return this.cx.comCache('indisp:' + membroId, async () =>
      ok(await this.sb.from('indisponibilidades').select('*').eq('membro_id', membroId).order('data')));
  }
  async indisponiveisEntre(de: string, ate: string): Promise<Indisponibilidade[]> {
    return ok(await this.sb.from('indisponibilidades').select('*').gte('data', de).lte('data', ate));
  }
  async indisponiveisNaData(data: string): Promise<Indisponibilidade[]> {
    return ok(await this.sb.from('indisponibilidades').select('*').eq('data', data));
  }
  async adicionarIndisponibilidade(data: string, motivo: string) {
    ok(await this.sb.from('indisponibilidades').insert({ data, motivo: motivo || null }));
  }
  async removerIndisponibilidade(id: string) {
    ok(await this.sb.from('indisponibilidades').delete().eq('id', id));
  }
}
