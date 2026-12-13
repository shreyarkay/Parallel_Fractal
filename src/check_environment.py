"""Read-only environment, dependency, and PyTorch verification script."""

import importlib
import platform
import sys

REQUIRED_PACKAGES = [
    ("numpy", "numpy"),
    ("pandas", "pandas"),
    ("rasterio", "rasterio"),
    ("scipy", "scipy"),
    ("matplotlib", "matplotlib"),
    ("scikit-learn", "sklearn"),
    ("torch", "torch"),
]


def main() -> int:
    failures = []

    print("=== Python Environment ===")
    print(f"OS: {platform.platform()}")
    print(f"Python version: {sys.version.replace(chr(10), ' ')}")
    print(f"Python executable: {sys.executable}")

    print("\n=== Package Imports & Versions ===")
    modules = {}
    for dist_name, import_name in REQUIRED_PACKAGES:
        try:
            mod = importlib.import_module(import_name)
            version = getattr(mod, "__version__", "unknown")
            modules[import_name] = mod
            print(f"[PASS] {dist_name} ({import_name}): {version}")
        except Exception as exc:
            failures.append(f"Import {dist_name} ({import_name}): {exc}")
            print(f"[FAIL] {dist_name} ({import_name}): {exc}")

    print("\n=== PyTorch & Hardware Verification ===")
    torch = modules.get("torch")
    if torch is None:
        failures.append("PyTorch checks skipped because torch failed to import.")
        print("[FAIL] torch not available")
    else:
        print(f"[PASS] PyTorch version: {torch.__version__}")
        cuda_available = torch.cuda.is_available()
        print(f"[INFO] torch.cuda.is_available(): {cuda_available}")
        if cuda_available:
            for idx in range(torch.cuda.device_count()):
                print(f"[INFO] GPU {idx}: {torch.cuda.get_device_name(idx)}")
        else:
            print("[INFO] Running in CPU-only mode (baseline requirement).")

        try:
            a = torch.tensor([1.0, 2.0, 3.0], dtype=torch.float32)
            b = torch.tensor([4.0, 5.0, 6.0], dtype=torch.float32)
            dot = float(torch.dot(a, b).item())
            assert abs(dot - 32.0) < 1e-6, f"Unexpected dot product: {dot}"
            print(f"[PASS] CPU tensor operation: dot([1,2,3], [4,5,6]) = {dot}")
        except Exception as exc:
            failures.append(f"CPU tensor operation failed: {exc}")
            print(f"[FAIL] CPU tensor operation: {exc}")

        if cuda_available:
            try:
                ga = torch.tensor([1.0, 2.0, 3.0], dtype=torch.float32, device="cuda")
                gb = torch.tensor([4.0, 5.0, 6.0], dtype=torch.float32, device="cuda")
                gdot = float(torch.dot(ga, gb).item())
                assert abs(gdot - 32.0) < 1e-6, f"Unexpected GPU dot product: {gdot}"
                print(f"[PASS] CUDA tensor operation: dot([1,2,3], [4,5,6]) = {gdot}")
            except Exception as exc:
                failures.append(f"CUDA tensor operation failed: {exc}")
                print(f"[FAIL] CUDA tensor operation: {exc}")

    print("\n=== Summary ===")
    if failures:
        print(f"[FAIL] {len(failures)} check(s) failed:")
        for item in failures:
            print(f"  - {item}")
        return 1

    print("[PASS] All environment checks succeeded.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

