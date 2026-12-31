/** A node of {@link FakeAudioContext}: what it is connected to. */
class FakeNode {
  readonly to = new Set<unknown>();
  connect(node: unknown): void {
    this.to.add(node);
  }
  disconnect(): void {
    this.to.clear();
  }
}

class FakeSource extends FakeNode {
  constructor(readonly element: HTMLMediaElement) {
    super();
  }
}

class FakeDelay extends FakeNode {
  readonly delayTime = { value: 0 };
}

/** The Web Audio API as the clip viewer uses it (T6.2): suspended until the test runs it. */
export class FakeAudioContext extends EventTarget {
  static readonly instances: FakeAudioContext[] = [];
  state: AudioContextState = 'suspended';
  outputLatency = 0;
  readonly destination = new FakeNode();
  readonly delays: FakeDelay[] = [];
  /** `resume` lets the audio run at once, as after a click. */
  allowed = false;
  readonly #sources: FakeSource[] = [];

  constructor() {
    super();
    FakeAudioContext.instances.push(this);
  }

  /** The elements taken into the graph. */
  get sources(): HTMLMediaElement[] {
    return this.#sources.map(({ element }) => element);
  }

  run(): void {
    this.state = 'running';
    this.dispatchEvent(new Event('statechange'));
  }

  resume(): Promise<void> {
    if (this.allowed) {
      this.run();
    }
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }

  createMediaElementSource(element: HTMLMediaElement): FakeSource {
    if (this.sources.includes(element)) {
      throw new DOMException('The element has a source node already.', 'InvalidStateError');
    }
    const source = new FakeSource(element);
    this.#sources.push(source);
    return source;
  }

  createDelay(): FakeDelay {
    const delay = new FakeDelay();
    this.delays.push(delay);
    return delay;
  }

  /** How long after `element` its sound reaches the speakers, s; null when it does not. */
  heardAfter(element: HTMLMediaElement): number | null {
    const source = this.#sources.find((node) => node.element === element);
    const [delay, ...others] = [...(source?.to ?? [])];
    return others.length === 0 && delay instanceof FakeDelay && delay.to.has(this.destination)
      ? delay.delayTime.value
      : null;
  }
}
