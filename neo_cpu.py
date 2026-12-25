"""Optional local CPU detector, using the MediaPipe Tasks 1.5.0 C interface.
Loaded only when the browser cannot initialize MediaPipe. No file-based images.
"""
import atexit
import ctypes as c
import threading
import time
from pathlib import Path
from cpu.base_options_c import MpBaseOptionsC
from cpu.landmark_c import MpNormalizedLandmarksC

ROOT = Path(__file__).resolve().parent

class Options(c.Structure):
    _fields_ = [
        ('base', MpBaseOptionsC), ('mode', c.c_int), ('count', c.c_int),
        ('detection', c.c_float), ('presence', c.c_float), ('tracking', c.c_float),
        ('callback', c.c_void_p), ('user', c.c_void_p),
    ]

class Result(c.Structure):
    _fields_ = [
        ('handedness', c.c_void_p), ('handedness_count', c.c_uint32),
        ('hands', c.POINTER(MpNormalizedLandmarksC)), ('count', c.c_uint32),
        ('world', c.c_void_p), ('world_count', c.c_uint32),
    ]

class Detector:
    def __init__(self):
        lib = c.CDLL(str(ROOT / 'cpu' / 'libmediapipe.dll'))
        self.lib = lib
        ptr = c.c_void_p
        ref = c.POINTER
        num = c.c_int
        def bind(name, argtypes, result=None):
            fn = getattr(lib, name)
            fn.argtypes, fn.restype = argtypes, result
            return fn

        free_error = bind('MpErrorFree', [c.c_char_p])
        def checked(name, *args):
            fn = bind(name, [*args, ref(c.c_char_p)], num)
            def call(*values):
                err = c.c_char_p()
                try:
                    code = fn(*values, c.byref(err))
                    if code:
                        raise RuntimeError((err.value or b'CPU detection failed').decode(errors='replace'))
                finally:
                    if err.value is not None:
                        free_error(err)
            return call

        create = checked('MpHandLandmarkerCreate', ref(Options), ref(ptr))
        self.new_image = checked('MpImageCreateFromUint8Data', num, num, num, c.c_char_p, num, ref(ptr))
        self.run_video = checked('MpHandLandmarkerDetectForVideo', ptr, ptr, ptr, c.c_int64, ref(Result))
        self.free_image = bind('MpImageFree', [ptr])
        self.free_result = bind('MpHandLandmarkerCloseResult', [ref(Result)])
        self.close = checked('MpHandLandmarkerClose', ptr)
        self.handle = ptr()
        # Load by buffer to support spaces and non-ASCII install paths.
        self.model = (ROOT / 'site/vendor/hand_landmarker.task').read_bytes()
        base = MpBaseOptionsC(model_asset_buffer=self.model, model_asset_buffer_count=len(self.model),
                              delegate=1, file_descriptor=-1, cpu_num_threads=2, cpu_use_xnnpack=True)
        opts = Options(base, 2, 1, .46, .50, .50, None, None)
        create(c.byref(opts), c.byref(self.handle))
        self.stamp = 0
        print('NEO | MediaPipe CPU', flush=True)

    def detect(self, rgba, w, h):
        if not (1 <= w <= 768 and 1 <= h <= 768 and len(rgba) == 4*w*h):
            raise ValueError('Invalid RGBA dimensions')
        self.stamp = max(self.stamp + 1, time.monotonic_ns() // 1_000_000)
        image, result = c.c_void_p(), Result()
        self.new_image(2, w, h, rgba, len(rgba), c.byref(image))
        try:
            self.run_video(self.handle, image, None, self.stamp, c.byref(result))
            try:
                if result.count == 1 and result.hands[0].landmarks_count == 21:
                    points = result.hands[0].landmarks
                    return [(float(points[i].x), float(points[i].y), float(points[i].z)) for i in range(21)]
                return None
            finally:
                self.free_result(c.byref(result))
        finally:
            self.free_image(image)

_lock = threading.Lock()
# VIDEO tracking remembers previous frames. AR crops the image around a
# moving hand, so its tracking history must stay separate from Classic's.
_detectors = {}

def infer(data, w, h, mode):
    with _lock:
        if mode not in _detectors:
            _detectors[mode] = Detector()
        return _detectors[mode].detect(data, w, h)

@atexit.register
def shutdown():
    with _lock:
        for detector in _detectors.values():
            detector.close(detector.handle)
        _detectors.clear()
