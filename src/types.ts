export type Kind = 'bench' | 'chair' | 'cover' | 'door' | 'stairs' | 'escalator' | 'block' | 'people' | 'view' | 'lift' | 'ramp' | 'toilet';
/** mine: a person checked it. seen: the camera is confident. unsure: the camera thinks so, nobody has checked. */
export type Trust = 'mine' | 'seen' | 'unsure';
export interface Box { x: number; y: number; w: number; h: number }          // fractions of the camera picture, x and y at the centre
export interface Det { kind: Kind; box: Box; p: number; n?: number; poly?: number[]; agree?: boolean; label?: string }
export interface Scene { sky: number; ceiling: number; cover: number; path: number; people: number; rail: boolean; seat: Float32Array }
/** open air, under cover, or indoors */
export type Over = 0 | 1 | 2;
export interface Step { x: number; y: number; d: number; t: number; o: Over }  // metres from the start
export interface Place { id: string; kind: Kind; name?: string; trust: Trust; d: number; side: number; t: number; rail?: boolean; note?: string; cut?: string; photo?: string }
export type Moves = 'own' | 'aid' | 'chair';
export type Cold = 0 | 1 | 2;
export interface Person { name: string; moves: Moves; stairs: boolean; rest: number; cold: Cold; out: number }
export interface Note { by: string; text: string; at: number; stop?: string }
/** how the walk was measured: steps and compass, GPS, or a person's own estimate */
export type Measured = 'steps' | 'gps' | 'you';
export interface Outing {
  id: string; title: string; made: number; edited: number; where?: string; lat?: number; lon?: number; length: number; measured: Measured; path: Step[]; places: Place[]; goal?: string; oneway?: boolean; energy: -1 | 0 | 1;
  when?: number; person: Person; notes: Note[]; coming: string[]; turn?: number; shared?: boolean; went?: number;
}
export const SEATS: Kind[] = ['bench', 'chair'], WARM: Kind[] = ['cover', 'door'];
export const uid = () => Math.random().toString(36).slice(2, 9);
