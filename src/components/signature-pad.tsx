import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function SignaturePad({
  value,
  onChange,
  label = "Client signature",
}: {
  value: string;
  onChange: (dataUrl: string) => void;
  label?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [mode, setMode] = useState<"draw" | "upload">("draw");
  const [hasStroke, setHasStroke] = useState(Boolean(value));

  useEffect(() => {
    if (mode !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 480;
    const height = canvas.clientHeight || 140;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#111111";
  }, [mode]);

  function pointFor(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const p = pointFor(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = pointFor(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    setHasStroke(true);
  }

  function handlePointerUp() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    onChange(canvas.toDataURL("image/png"));
  }

  function handleClear() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
    onChange("");
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <div className="flex gap-1">
          <Button
            type="button"
            size="sm"
            variant={mode === "draw" ? "secondary" : "ghost"}
            onClick={() => setMode("draw")}
          >
            Draw
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "upload" ? "secondary" : "ghost"}
            onClick={() => setMode("upload")}
          >
            Upload image
          </Button>
        </div>
      </div>

      {mode === "draw" ? (
        <div className="relative overflow-hidden rounded-lg border border-dashed bg-white">
          <canvas
            ref={canvasRef}
            className="h-36 w-full touch-none cursor-crosshair"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
          {!hasStroke && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-neutral-400">
              Sign here with mouse or touch
            </span>
          )}
        </div>
      ) : (
        <div className="space-y-2 rounded-lg border border-dashed bg-white p-4">
          <Input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 1_000_000) {
                toast.error("Please use a signature image under 1 MB.");
                return;
              }
              const reader = new FileReader();
              reader.onload = () => {
                onChange(String(reader.result));
                setHasStroke(true);
              };
              reader.readAsDataURL(file);
            }}
          />
          {value && (
            <div className="flex h-24 items-center justify-center rounded border bg-neutral-50 p-2">
              <img
                src={value}
                alt="Uploaded signature"
                className="max-h-20 w-auto object-contain"
              />
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={handleClear}>
          Clear signature
        </Button>
      </div>
    </div>
  );
}
