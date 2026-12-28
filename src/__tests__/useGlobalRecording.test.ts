import type {
  BroadcastPickerPresentationEvent,
  ScreenRecordingEvent,
  ScreenRecordingFile,
} from '../types';

type EffectEntry = {
  deps: unknown[] | undefined;
  cleanup: (() => void) | void;
};

const mockReactState = {
  cursor: 0,
  store: [] as any[],
  pendingEffects: [] as Array<() => void>,
  effectCleanups: [] as Array<(() => void) | void>,
  depsChanged(
    prev: unknown[] | undefined,
    next: unknown[] | undefined
  ): boolean {
    if (!prev || !next || prev.length !== next.length) return true;
    return next.some((item, idx) => !Object.is(item, prev[idx]));
  },
};

jest.mock('react', () => ({
  useState: (initial: any) => {
    const idx = mockReactState.cursor++;
    if (!(idx in mockReactState.store)) {
      mockReactState.store[idx] =
        typeof initial === 'function' ? initial() : initial;
    }
    const setState = (next: any) => {
      mockReactState.store[idx] =
        typeof next === 'function' ? next(mockReactState.store[idx]) : next;
    };
    return [mockReactState.store[idx], setState];
  },
  useRef: (initial: any) => {
    const idx = mockReactState.cursor++;
    if (!(idx in mockReactState.store)) {
      mockReactState.store[idx] = { current: initial };
    }
    return mockReactState.store[idx];
  },
  useEffect: (fn: () => (() => void) | void, deps?: unknown[]) => {
    const idx = mockReactState.cursor++;
    const prev: EffectEntry | undefined = mockReactState.store[idx];
    if (!prev || mockReactState.depsChanged(prev.deps, deps)) {
      mockReactState.pendingEffects.push(() => {
        if (prev?.cleanup) prev.cleanup();
        const cleanup = fn();
        mockReactState.store[idx] = { deps, cleanup };
        mockReactState.effectCleanups[idx] = cleanup;
      });
    }
  },
}));

const mockScreenRecorderFns = {
  screenListener: undefined as
    ((event: ScreenRecordingEvent) => void) | undefined,
  broadcastListener: undefined as
    ((event: BroadcastPickerPresentationEvent) => void) | undefined,
  removeScreenListener: jest.fn(),
  removeBroadcastListener: jest.fn(),
  addScreenRecordingListener: jest.fn(),
  addBroadcastPickerListener: jest.fn(),
  retrieveLastGlobalRecording: jest.fn<ScreenRecordingFile | undefined, []>(),
};

mockScreenRecorderFns.addScreenRecordingListener.mockImplementation(
  ({ listener }: { listener: (event: ScreenRecordingEvent) => void }) => {
    mockScreenRecorderFns.screenListener = listener;
    return mockScreenRecorderFns.removeScreenListener;
  }
);
mockScreenRecorderFns.addBroadcastPickerListener.mockImplementation(
  (listener: (event: BroadcastPickerPresentationEvent) => void) => {
    mockScreenRecorderFns.broadcastListener = listener;
    return mockScreenRecorderFns.removeBroadcastListener;
  }
);

jest.mock('../functions', () => ({
  addScreenRecordingListener: (...args: any[]) =>
    mockScreenRecorderFns.addScreenRecordingListener(...args),
  addBroadcastPickerListener: (...args: any[]) =>
    mockScreenRecorderFns.addBroadcastPickerListener(...args),
  retrieveLastGlobalRecording: () =>
    mockScreenRecorderFns.retrieveLastGlobalRecording(),
}));

import { useGlobalRecording } from '../hooks/useGlobalRecording';

function renderHook<T>(fn: () => T): T {
  mockReactState.cursor = 0;
  mockReactState.pendingEffects = [];
  const result = fn();
  const effects = mockReactState.pendingEffects;
  mockReactState.pendingEffects = [];
  effects.forEach((run) => run());
  return result;
}

function unmountHook() {
  mockReactState.effectCleanups.forEach((cleanup) => cleanup?.());
  mockReactState.effectCleanups = [];
  mockReactState.store = [];
  mockReactState.cursor = 0;
}

describe('useGlobalRecording', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockReactState.store = [];
    mockReactState.effectCleanups = [];
    mockReactState.cursor = 0;
    mockScreenRecorderFns.screenListener = undefined;
    mockScreenRecorderFns.broadcastListener = undefined;
  });

  afterEach(() => {
    unmountHook();
    jest.useRealTimers();
  });

  it('does not re-subscribe native listeners when inline callback props change across renders', () => {
    const onStarted1 = jest.fn();
    const onStarted2 = jest.fn();

    renderHook(() =>
      useGlobalRecording({
        onRecordingStarted: onStarted1,
      })
    );
    expect(
      mockScreenRecorderFns.addScreenRecordingListener
    ).toHaveBeenCalledTimes(1);
    expect(
      mockScreenRecorderFns.addBroadcastPickerListener
    ).toHaveBeenCalledTimes(1);

    // Re-render with a new inline object and updated callback
    renderHook(() =>
      useGlobalRecording({
        onRecordingStarted: onStarted2,
      })
    );
    expect(
      mockScreenRecorderFns.addScreenRecordingListener
    ).toHaveBeenCalledTimes(1);
    expect(
      mockScreenRecorderFns.addBroadcastPickerListener
    ).toHaveBeenCalledTimes(1);
    expect(mockScreenRecorderFns.removeScreenListener).not.toHaveBeenCalled();

    // Latest callback ref should be invoked
    mockScreenRecorderFns.screenListener?.({ type: 'global', reason: 'began' });
    expect(onStarted1).not.toHaveBeenCalled();
    expect(onStarted2).toHaveBeenCalledTimes(1);
  });

  it('cancels pending settle timer on unmount so onRecordingFinished is not invoked after unmount', () => {
    const onFinished = jest.fn();
    mockScreenRecorderFns.retrieveLastGlobalRecording.mockReturnValue({
      path: 'file:///tmp/rec.mp4',
      name: 'rec.mp4',
      size: 1024,
      duration: 5,
      enabledMicrophone: true,
    });

    renderHook(() =>
      useGlobalRecording({
        settledTimeMs: 500,
        onRecordingFinished: onFinished,
      })
    );

    mockScreenRecorderFns.screenListener?.({ type: 'global', reason: 'began' });
    mockScreenRecorderFns.screenListener?.({ type: 'global', reason: 'ended' });

    // Unmount before settledTimeMs elapses
    unmountHook();
    jest.advanceTimersByTime(1000);

    expect(onFinished).not.toHaveBeenCalled();
    expect(mockScreenRecorderFns.removeScreenListener).toHaveBeenCalledTimes(1);
    expect(mockScreenRecorderFns.removeBroadcastListener).toHaveBeenCalledTimes(
      1
    );
  });

  it('ignores withinApp events and delivers global recording files after settle delay', () => {
    const onStarted = jest.fn();
    const onFinished = jest.fn();
    const onDismissed = jest.fn();
    const mockFile: ScreenRecordingFile = {
      path: 'file:///tmp/rec.mp4',
      name: 'rec.mp4',
      size: 2048,
      duration: 12,
      enabledMicrophone: false,
    };
    mockScreenRecorderFns.retrieveLastGlobalRecording.mockReturnValue(mockFile);

    renderHook(() =>
      useGlobalRecording({
        settledTimeMs: 300,
        onRecordingStarted: onStarted,
        onRecordingFinished: onFinished,
        onBroadcastModalDismissed: onDismissed,
      })
    );

    mockScreenRecorderFns.screenListener?.({
      type: 'withinApp',
      reason: 'began',
    });
    expect(onStarted).not.toHaveBeenCalled();

    mockScreenRecorderFns.broadcastListener?.('dismissed');
    expect(onDismissed).toHaveBeenCalledTimes(1);

    mockScreenRecorderFns.screenListener?.({ type: 'global', reason: 'ended' });
    jest.advanceTimersByTime(299);
    expect(onFinished).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onFinished).toHaveBeenCalledWith(mockFile);
  });
});
