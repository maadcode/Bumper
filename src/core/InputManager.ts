import { sfx } from '../audio/sfx';

export class InputManager {
  private readonly keysDown = new Set<string>();
  private spaceQueued = false;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;
  private readonly onPointerDownBound: () => void;

  constructor() {
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onBlurBound = () => this.keysDown.clear();
    this.onPointerDownBound = () => sfx.unlock();

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    window.addEventListener('pointerdown', this.onPointerDownBound);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    sfx.unlock();
    const code = e.code;

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (code === 'Space' && !e.repeat && !this.keysDown.has('Space')) {
      this.spaceQueued = true;
    }

    this.keysDown.add(code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  public getThrottle(): number {
    const up = this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp');
    const down = this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown');
    if (up && !down) return 1;
    if (down && !up) return -1;
    return 0;
  }

  public getSteer(): number {
    const left = this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft');
    const right = this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight');
    if (left && !right) return 1;
    if (right && !left) return -1;
    return 0;
  }

  public consumeSpacePress(): boolean {
    if (this.spaceQueued) {
      this.spaceQueued = false;
      return true;
    }
    return false;
  }

  public clearQueuedActions(): void {
    this.spaceQueued = false;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    window.removeEventListener('pointerdown', this.onPointerDownBound);
    this.keysDown.clear();
  }
}
