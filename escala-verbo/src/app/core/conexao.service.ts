import { Injectable, signal } from '@angular/core';

interface Salvo<T> { em: number; dados: T }
export interface RespostaPendente { id: string; status: 'confirmado' | 'recusado'; motivo: string | null; em: number }

const FILA = 'fila-respostas';

/** Internet, dados salvos no celular e respostas na fila (modo sem internet). */
@Injectable({ providedIn: 'root' })
export class ConexaoService {
  readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
  /** Quando a tela está mostrando dados salvos: horário em que foram salvos. */
  readonly dadosDe = signal<number | null>(null);
  readonly pendentes = signal<RespostaPendente[]>(this.lerFila());
  private aoVoltar: (() => void)[] = [];

  constructor() {
    window.addEventListener('online', () => {
      this.online.set(true);
      this.aoVoltar.forEach((f) => f());
    });
    window.addEventListener('offline', () => this.online.set(false));
  }

  quandoVoltar(f: () => void) {
    this.aoVoltar.push(f);
  }

  ehErroDeRede(e: unknown): boolean {
    if (!navigator.onLine) return true;
    const msg = (e as { message?: string })?.message ?? String(e);
    return /Failed to fetch|NetworkError|Load failed|fetch failed|Network request failed/i.test(msg);
  }

  salvar<T>(chave: string, dados: T) {
    try {
      localStorage.setItem('cache:' + chave, JSON.stringify({ em: Date.now(), dados }));
    } catch { /* armazenamento cheio ou bloqueado */ }
  }

  ler<T>(chave: string): Salvo<T> | null {
    try {
      const s = localStorage.getItem('cache:' + chave);
      return s ? (JSON.parse(s) as Salvo<T>) : null;
    } catch {
      return null;
    }
  }

  /** Leitura com plano B: se não houver internet, devolve a última versão salva. */
  async comCache<T>(chave: string, buscar: () => Promise<T>): Promise<T> {
    try {
      const dados = await buscar();
      this.salvar(chave, dados);
      this.dadosDe.set(null);
      this.online.set(true);
      return dados;
    } catch (e) {
      if (this.ehErroDeRede(e)) {
        this.online.set(false);
        const salvo = this.ler<T>(chave);
        if (salvo) {
          this.dadosDe.set(Math.min(this.dadosDe() ?? salvo.em, salvo.em));
          return salvo.dados;
        }
      }
      throw e;
    }
  }

  // ---- fila de respostas (Confirmar / Não posso ir sem internet) ----
  private lerFila(): RespostaPendente[] {
    try { return JSON.parse(localStorage.getItem(FILA) ?? '[]'); } catch { return []; }
  }
  private gravarFila(l: RespostaPendente[]) {
    try { localStorage.setItem(FILA, JSON.stringify(l)); } catch { /* ignora */ }
    this.pendentes.set(l);
  }
  enfileirar(r: Omit<RespostaPendente, 'em'>) {
    this.gravarFila([...this.lerFila().filter((x) => x.id !== r.id), { ...r, em: Date.now() }]);
  }
  tirarDaFila(id: string) {
    this.gravarFila(this.lerFila().filter((x) => x.id !== id));
  }
  fila(): RespostaPendente[] {
    return this.lerFila();
  }
}
