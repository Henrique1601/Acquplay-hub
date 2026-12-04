'use client';

import React, { useEffect, useState } from 'react';
import { GlassCard } from '@/components/ui/GlassCard';
import {
  Bot,
  FolderOpen,
  FolderSync,
  Save,
  Terminal,
  Loader2,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

interface RoboPastaPanelProps {
  mesReferencia: string;
  isBusy: boolean;
  onImportarDaPasta: (basePath: string, ano: string, mes: string) => Promise<void>;
  onSalvarNaPasta: (basePath: string, ano: string, mes: string) => Promise<void>;
}

export function RoboPastaPanel({
  mesReferencia,
  isBusy,
  onImportarDaPasta,
  onSalvarNaPasta
}: RoboPastaPanelProps) {
  const [basePath, setBasePath] = useState('');
  const [anoOverride, setAnoOverride] = useState<string | null>(null);
  const [mesOverride, setMesOverride] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [erroMsg, setErroMsg] = useState<string | null>(null);

  const parteMesProp = mesReferencia.split('/')[0]?.trim() || 'Outubro';
  const parteAnoProp = mesReferencia.split('/')[1]?.trim();
  const mes = mesOverride ?? parteMesProp;
  const ano = anoOverride ?? (parteAnoProp && /^\d{4}$/.test(parteAnoProp) ? parteAnoProp : '2026');

  useEffect(() => {
    let ativo = true;
    const salvo = window.localStorage.getItem('acquaplay_base_dir');
    if (salvo) {
      Promise.resolve().then(() => {
        if (ativo) setBasePath(salvo);
      });
      return () => {
        ativo = false;
      };
    }
    fetch('/api/robo-pasta')
      .then(res => res.json())
      .then(data => {
        if (ativo && data?.defaultBaseDir) {
          setBasePath(data.defaultBaseDir);
        }
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, []);

  const handleBasePathChange = (val: string) => {
    setBasePath(val);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('acquaplay_base_dir', val);
    }
  };

  const executar = async (fn: () => Promise<void>, okMsg: string) => {
    setErroMsg(null);
    setStatusMsg(null);
    try {
      await fn();
      setStatusMsg(okMsg);
    } catch (err: unknown) {
      setErroMsg(err instanceof Error ? err.message : 'Falha ao executar ação na pasta.');
    }
  };

  return (
    <GlassCard className="mb-6 p-5 border-cyan-500/25 bg-slate-900/60">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Robô Híbrido (Pasta Local + Portal Comgás)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Lê automaticamente PDFs e planilhas de <code className="text-cyan-300">Acquaplay/{ano}/...</code> e salva o fechamento completo pronto na pasta de saída.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300 bg-slate-950/70 border border-slate-800 px-3 py-1.5 rounded-lg">
          <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>Portal Comgás:</span>
          <code className="text-cyan-300">npm run robo:comgas -- --mes={mes}</code>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-6">
          <label className="block text-[11px] font-medium text-slate-400 mb-1">
            Pasta Raiz Acquaplay (neste PC)
          </label>
          <div className="relative">
            <FolderOpen className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={basePath}
              onChange={e => handleBasePathChange(e.target.value)}
              placeholder="Ex: C:\Users\conta\OneDrive\Acquaplay"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/50"
            />
          </div>
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] font-medium text-slate-400 mb-1">
            Ano
          </label>
          <input
            type="text"
            value={ano}
            onChange={e => setAnoOverride(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/50"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] font-medium text-slate-400 mb-1">
            Mês
          </label>
          <input
            type="text"
            value={mes}
            onChange={e => setMesOverride(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/50"
          />
        </div>

        <div className="md:col-span-12 flex flex-wrap sm:flex-nowrap gap-2">
          <button
            type="button"
            disabled={isBusy || !basePath.trim()}
            onClick={() =>
              executar(
                () => onImportarDaPasta(basePath.trim(), ano.trim(), mes.trim()),
                `Importação da pasta concluída para ${mes}/${ano}.`
              )
            }
            className="flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-medium transition disabled:opacity-40 cursor-pointer"
          >
            {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderSync className="w-4 h-4" />}
            Importar da Pasta
          </button>

          <button
            type="button"
            disabled={isBusy || !basePath.trim()}
            onClick={() =>
              executar(
                () => onSalvarNaPasta(basePath.trim(), ano.trim(), mes.trim()),
                `Fechamento (.xlsx + Relatório Sérgio) salvo em Acquaplay execução/fechamentos/${mes}.`
              )
            }
            className="flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-medium transition disabled:opacity-40 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            Salvar Saída
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="mt-3 flex items-center gap-2 text-xs text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {erroMsg && (
        <div className="mt-3 flex items-center gap-2 text-xs text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{erroMsg}</span>
        </div>
      )}
    </GlassCard>
  );
}
