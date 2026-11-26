import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client: SupabaseClient = createClient(environment.supabaseUrl, environment.supabaseKey);
}

/** Transforma erros do banco em mensagens que o usuário entende. */
export function mensagemErro(e: unknown): string {
  const err = e as { message?: string; code?: string; details?: string } | null;
  const msg = err?.message ?? String(e);
  if (msg.includes('CONFLITO_HORARIO:')) return msg.split('CONFLITO_HORARIO:')[1]!.trim();
  if (msg.includes('SEM_PERMISSAO:')) return msg.split('SEM_PERMISSAO:')[1]!.trim();
  if (msg.includes('um_departamento_por_culto'))
    return 'Essa pessoa já está escalada em outro departamento neste culto.';
  if (err?.code === '42501' || msg.includes('row-level security'))
    return 'Você não tem permissão para fazer isso.';
  if (err?.code === '23505') return 'Esse registro já existe.';
  if (msg.includes('Invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (msg.includes('Email not confirmed')) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
  if (msg.includes('User already registered')) return 'Já existe uma conta com esse e-mail.';
  if (msg.includes('Password should be')) return 'A senha precisa ter pelo menos 6 caracteres.';
  return msg;
}
