import type { ReactElement } from 'react';
import { Cpu } from 'lucide-react';

const ROWS: ReadonlyArray<[string, string, string]> = [
  ['Sistema', 'Windows 10 64-bit', 'Windows 11 64-bit'],
  ['CPU', 'Core i3 8ª gen / Ryzen 3 2200G', 'Core i5 10ª gen / Ryzen 5 3600 o más'],
  ['RAM', '8 GB', '16 GB'],
  ['Gráficos', 'Integrados con H.264/VP9 por hardware', 'Iris Xe, Vega 8 o dedicada'],
  ['Disco', '2 GB libres + caché', 'SSD con 10 GB libres'],
  ['Internet', '10 Mbps estables', '25 Mbps o más, por cable']
];

/** Short version of docs/requisitos-del-sistema.md, shown in Settings → Acerca de. */
export function SystemRequirementsSummary(): ReactElement {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-ground p-3">
      <h3 className="inline-flex items-center gap-1.5 font-semibold text-ink">
        <Cpu className="h-4 w-4 text-muted" />
        Requisitos del sistema
      </h3>
      <table className="w-full text-[11px]">
        <thead>
          <tr className="text-left text-faint">
            <th className="py-0.5 pr-2 font-semibold" />
            <th className="py-0.5 pr-2 font-semibold">Mínimo</th>
            <th className="py-0.5 font-semibold">Recomendado</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([k, min, rec]) => (
            <tr key={k} className="border-t border-white/[0.05] align-top">
              <td className="py-1 pr-2 font-semibold text-ink-soft">{k}</td>
              <td className="py-1 pr-2 text-muted">{min}</td>
              <td className="py-1 text-muted">{rec}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-muted">
        Con animaciones en Suave y video a 720p, Proyecta funciona en el equipo mínimo. El detalle completo (pantallas,
        audio y karaoke) está en docs/requisitos-del-sistema.md.
      </p>
    </div>
  );
}
