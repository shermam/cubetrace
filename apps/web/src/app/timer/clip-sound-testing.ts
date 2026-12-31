/** A node of {@link FakeAudioContext}: what it is connected to. */
class FakeNode {
  readonly to = new Set<unknown>();
  connect(node: unknown): void {
    this.to.add(node);
  }
  disconnect(node?: unknown): void {
    if (node === undefined) {
      this.to.clear();
    } else {
      this.to.delete(node);
    }
  }
}

class FakeSource extends FakeNode {
  constructor(readonly element: HTMLMediaElement) {
    super();
  }
}

class FakeDelay extends FakeNode {
  readonly delayTime = { value: 0 };
  constructor(readonly maxSeconds: number) {
    super();
  }
}

class FakeGain extends FakeNode {
  readonly gain = { value: 1 };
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

  createGain(): FakeGain {
    return new FakeGain();
  }

  createDelay(maxSeconds = 1): FakeDelay {
    const delay = new FakeDelay(maxSeconds);
    this.delays.push(delay);
    return delay;
  }

  /**
   * How long after `element` its sound reaches the speakers, s; null when it does not. An element in
   * the graph must always lead to the speakers some way, silent or not: else it would not play.
   */
  heardAfter(element: HTMLMediaElement): number | null {
    const source = this.#sources.find((node) => node.element === element);
    const after = [...(source?.to ?? [])];
    if (
      source !== undefined &&
      !after.some((node) => node instanceof FakeGain && node.gain.value === 0)
    ) {
      throw new Error('The element leads nowhere: it would stand still.');
    }
    const delays = after.filter((node) => node instanceof FakeDelay);
    if (delays.length > 1) {
      throw new Error('The element is heard twice.');
    }
    const delay = delays.at(0);
    if (delay === undefined || !delay.to.has(this.destination)) {
      return null;
    }
    if (delay.delayTime.value > delay.maxSeconds) {
      throw new Error('The delay is longer than it can hold.');
    }
    return delay.delayTime.value;
  }
}
