const mockHybridObject = {
  getCameraPermissionStatus: jest.fn(() => 'granted'),
  getMicrophonePermissionStatus: jest.fn(() => 'granted'),
  requestCameraPermission: jest.fn(),
  requestMicrophonePermission: jest.fn(),
  addScreenRecordingListener: jest.fn(() => 42),
  removeScreenRecordingListener: jest.fn(),
  addBroadcastPickerListener: jest.fn(() => 7),
  removeBroadcastPickerListener: jest.fn(),
  startInAppRecording: jest.fn(),
  stopInAppRecording: jest.fn(),
  cancelInAppRecording: jest.fn(),
  requestScreenRecordingConsent: jest.fn(async () => true),
  releaseScreenRecordingConsent: jest.fn(),
  isScreenRecordingConsentGranted: jest.fn(() => false),
  getScreenRecordingSessionState: jest.fn(() => 'idle'),
  startGlobalRecording: jest.fn(),
  stopGlobalRecording: jest.fn(async () => undefined),
  retrieveLastGlobalRecording: jest.fn(() => undefined),
  clearRecordingCache: jest.fn(),
};

jest.mock('react-native-nitro-modules', () => ({
  NitroModules: {
    createHybridObject: jest.fn(() => mockHybridObject),
  },
}));

describe('NitroScreenRecorder JS API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHybridObject.getCameraPermissionStatus.mockReturnValue('granted');
    mockHybridObject.getMicrophonePermissionStatus.mockReturnValue('granted');
  });

  const loadModule = (os: 'ios' | 'android') => {
    jest.resetModules();
    jest.doMock('react-native', () => ({
      Platform: { OS: os },
    }));
    return require('../functions') as typeof import('../functions');
  };

  it('defaults ignoreRecordingsInitiatedElsewhere to false and cleans up listener', () => {
    const mod = loadModule('ios');
    const listener = jest.fn();
    const remove = mod.addScreenRecordingListener({ listener });

    expect(mockHybridObject.addScreenRecordingListener).toHaveBeenCalledWith(
      false,
      listener
    );
    remove();
    expect(mockHybridObject.removeScreenRecordingListener).toHaveBeenCalledWith(
      42
    );
  });

  it('validates settledTimeMs against 0, negative, NaN, and Infinity in stopGlobalRecording', async () => {
    const mod = loadModule('ios');
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    await mod.stopGlobalRecording();
    expect(mockHybridObject.stopGlobalRecording).toHaveBeenLastCalledWith(500);

    await mod.stopGlobalRecording({ settledTimeMs: 1200 });
    expect(mockHybridObject.stopGlobalRecording).toHaveBeenLastCalledWith(1200);

    for (const invalid of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
      await mod.stopGlobalRecording({ settledTimeMs: invalid });
      expect(mockHybridObject.stopGlobalRecording).toHaveBeenLastCalledWith(
        500
      );
    }

    expect(warnSpy).toHaveBeenCalledTimes(4);
    warnSpy.mockRestore();
  });

  it('checks microphone permission before Android global recording when enableMic is true', () => {
    const mod = loadModule('android');
    mockHybridObject.getMicrophonePermissionStatus.mockReturnValue('denied');

    expect(() =>
      mod.startGlobalRecording({
        options: { enableMic: true },
        onRecordingError: jest.fn(),
      })
    ).toThrow('Microphone permission not granted.');
    expect(mockHybridObject.startGlobalRecording).not.toHaveBeenCalled();
  });

  it('provides a fallback error callback when startGlobalRecording is called without one', () => {
    const mod = loadModule('ios');
    mod.startGlobalRecording({} as any);

    expect(mockHybridObject.startGlobalRecording).toHaveBeenCalledWith(
      false,
      false,
      expect.any(Function)
    );
  });

  it('returns a no-op cleanup for addBroadcastPickerListener on Android', () => {
    const mod = loadModule('android');
    const remove = mod.addBroadcastPickerListener(jest.fn());
    remove();

    expect(mockHybridObject.addBroadcastPickerListener).not.toHaveBeenCalled();
    expect(
      mockHybridObject.removeBroadcastPickerListener
    ).not.toHaveBeenCalled();
  });

  it('checks camera and microphone permissions before iOS in-app recording', async () => {
    const mod = loadModule('ios');
    mockHybridObject.getCameraPermissionStatus.mockReturnValue('denied');

    await expect(
      mod.startInAppRecording({
        options: {
          enableMic: true,
          enableCamera: true,
          cameraDevice: 'front',
          cameraPreviewStyle: { width: 100, height: 100 },
        },
        onRecordingFinished: jest.fn(),
      })
    ).rejects.toThrow('Camera permission not granted.');
  });
});
