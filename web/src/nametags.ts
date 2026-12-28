import type * as THREE from 'three';
import type { Player } from './player';

/** The name tags over the players: whose, how large and where. */
export class NameTags {
  /** Those whose names matter for the current shot, or null for everybody. */
  private only: Set<Player> | null = null;
  constructor(private players: Player[]) {}
  /** `battery`: pitcher, batter and catcher; `active`: fielders whose names are worth showing. */
  choose(shot: string, { battery, active, runners: r }: { battery: Player[]; active: Player[]; runners: Player[] }) { this.only = shot === 'tv' ? new Set(battery) : shot === 'fly' || shot === 'field' ? new Set([...active, ...r]) : shot === 'run' ? new Set(r) : null; }
  hide() { for (const p of this.players) p.tag.visible = false; }
  /** Over their heads as they stand now, so that they keep their size on screen. */
  place(pc: THREE.PerspectiveCamera) {
    for (const p of this.players) {
      const head = p.bonePos('HeadTop_End'), d = head.distanceTo(pc.position), k = pc.fov / 30; p.tag.visible = p.tagged && !!p.name && d > 7 && (!this.only || this.only.has(p));
      p.root.worldToLocal(head); p.tag.position.set(head.x, head.y + 0.1 + d * k * 0.0085, head.z); p.tag.scale.set(0.12 * k, 0.03 * k, 1).multiplyScalar(0.62);
    }
  }
}
