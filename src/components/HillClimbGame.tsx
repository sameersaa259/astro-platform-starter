import React, { useEffect, useRef, useState } from 'react';

const HillClimbGame = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  
  // Input state accessible by both loop and UI
  const inputRef = useRef({ left: false, right: false });
  // Ref to hold the reset function
  const resetGameRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Game constants
    const GRAVITY = 0.2;
    const FRICTION = 0.99;
    const GROUND_FRICTION = 0.8;
    const SEGMENT_WIDTH = 20;
    
    // Game State
    let running = true;
    let distance = 0;
    
    // Terrain
    const terrainPoints: { x: number; y: number }[] = [];
    const generateTerrain = (startX: number, count: number) => {
      let x = startX;
      let lastY = terrainPoints.length > 0 ? terrainPoints[terrainPoints.length - 1].y : 300;
      
      for (let i = 0; i < count; i++) {
        // Simple noise/randomness
        const slope = Math.sin(x * 0.01) * 20 + Math.sin(x * 0.03) * 10;
        const noise = (Math.random() - 0.5) * 5;
        let y = 300 + slope + noise;
        
        // Keep within bounds roughly
        if (y < 100) y = 100;
        if (y > 500) y = 500;

        terrainPoints.push({ x, y });
        x += SEGMENT_WIDTH;
      }
    };
    
    generateTerrain(0, 500); // Initial terrain

    // Physics Engine (Verlet Integration Lite)
    type Point = { x: number; y: number; oldX: number; oldY: number; locked?: boolean; mass: number };
    type Stick = { p1: Point; p2: Point; length: number; stiffness: number };

    const points: Point[] = [
      { x: 100, y: 200, oldX: 100, oldY: 200, mass: 1 }, // 0: Top Left Chassis
      { x: 180, y: 200, oldX: 180, oldY: 200, mass: 1 }, // 1: Top Right Chassis
      { x: 100, y: 240, oldX: 100, oldY: 240, mass: 1 }, // 2: Bottom Left Chassis
      { x: 180, y: 240, oldX: 180, oldY: 240, mass: 1 }, // 3: Bottom Right Chassis
      { x: 100, y: 260, oldX: 100, oldY: 260, mass: 2 }, // 4: Back Wheel
      { x: 180, y: 260, oldX: 180, oldY: 260, mass: 2 }, // 5: Front Wheel
    ];

    const sticks: Stick[] = [
        // Chassis Box
        { p1: points[0], p2: points[1], length: 80, stiffness: 1 },
        { p1: points[1], p2: points[3], length: 40, stiffness: 1 },
        { p1: points[3], p2: points[2], length: 80, stiffness: 1 },
        { p1: points[2], p2: points[0], length: 40, stiffness: 1 },
        { p1: points[0], p2: points[3], length: Math.sqrt(80*80 + 40*40), stiffness: 1 }, // Cross brace
        { p1: points[1], p2: points[2], length: Math.sqrt(80*80 + 40*40), stiffness: 1 }, // Cross brace

        // Suspension (Shocks)
        { p1: points[2], p2: points[4], length: 20, stiffness: 0.1 }, // Back Shock
        { p1: points[3], p2: points[5], length: 20, stiffness: 0.1 }, // Front Shock

        // Struts to keep wheels from flopping too much
        { p1: points[4], p2: points[5], length: 80, stiffness: 0.5 }, // Wheel axle
    ];

    const resetGame = () => {
        // Reset points
        const resetPoint = (idx: number, x: number, y: number) => {
            points[idx].x = x; points[idx].y = y;
            points[idx].oldX = x; points[idx].oldY = y;
        };
        resetPoint(0, 100, 200);
        resetPoint(1, 180, 200);
        resetPoint(2, 100, 240);
        resetPoint(3, 180, 240);
        resetPoint(4, 100, 260);
        resetPoint(5, 180, 260);

        terrainPoints.length = 0;
        generateTerrain(0, 500);
        distance = 0;
        setScore(0);
        setGameOver(false);
        running = true;
        loop();
    };
    
    // Expose resetGame to the ref
    resetGameRef.current = resetGame;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowRight') inputRef.current.right = true;
      if (e.code === 'ArrowLeft') inputRef.current.left = true;
      if (e.code === 'Space' && !running) resetGame();
    };

    const handleKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'ArrowRight') inputRef.current.right = false;
        if (e.code === 'ArrowLeft') inputRef.current.left = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    const updatePhysics = () => {
      // 1. Verlet Integration
      for (const p of points) {
        if (p.locked) continue;
        const vx = (p.x - p.oldX) * FRICTION;
        const vy = (p.y - p.oldY) * FRICTION;
        
        p.oldX = p.x;
        p.oldY = p.y;
        
        p.x += vx;
        p.y += vy;
        p.y += GRAVITY;
      }

      // 2. Constraints (Sticks) - Iterate multiple times for stability
      for (let i = 0; i < 5; i++) {
        for (const stick of sticks) {
            const dx = stick.p2.x - stick.p1.x;
            const dy = stick.p2.y - stick.p1.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const diff = stick.length - dist;
            const percent = (diff / dist) / 2 * stick.stiffness;
            const offsetX = dx * percent;
            const offsetY = dy * percent;

            if (!stick.p1.locked) {
                stick.p1.x -= offsetX;
                stick.p1.y -= offsetY;
            }
            if (!stick.p2.locked) {
                stick.p2.x += offsetX;
                stick.p2.y += offsetY;
            }
        }
      }

      // 3. Terrain Collision & Engine
      // Apply torque/force to wheels based on input
      const speed = 0.5;
      if (inputRef.current.right) {
        // Rear wheel drive
        points[4].x += speed;
      }
      if (inputRef.current.left) {
        points[4].x -= speed;
      }

      for (const p of points) {
        // Find ground segment below point
        // Terrain is sorted by X
        // Optimization: since segments are regular width
        const index = Math.floor(p.x / SEGMENT_WIDTH);
        if (index >= 0 && index < terrainPoints.length - 1) {
            const p1 = terrainPoints[index];
            const p2 = terrainPoints[index + 1];
            
            // Linear interpolation to find ground height at p.x
            const t = (p.x - p1.x) / SEGMENT_WIDTH;
            const groundY = p1.y + t * (p2.y - p1.y);
            
            const radius = 10; // Approximate wheel radius for collision
            
            if (p.y + radius > groundY) {
                // Collision response
                const overlap = (p.y + radius) - groundY;
                
                // Simple projection up
                // Get ground normal approximate
                const dx = p2.x - p1.x;
                const dy = p2.y - p1.y;
                // const angle = Math.atan2(dy, dx);
                
                // Resolve along normal? Or just push up?
                // Just pushing up for simplicity, with friction
                p.y -= overlap;
                
                // Ground friction
                const vx = p.x - p.oldX;
                p.oldX = p.x - (vx * GROUND_FRICTION);
            }
        }
      }
      
      // Update camera/world
      // Center camera on car x
      const carX = (points[0].x + points[1].x) / 2;
      distance = Math.floor(carX / 10);
      setScore(distance);

      // Endless terrain
      if (terrainPoints[terrainPoints.length - 1].x < carX + 1000) {
        generateTerrain(terrainPoints[terrainPoints.length - 1].x + SEGMENT_WIDTH, 50);
      }

      // Check Game Over (Car flipped)
      // If chassis points are below wheel points significantly or angle is bad?
      // Simple check: if chassis touches ground
      const chassisPoints = [points[0], points[1]]; // Top points
      for (const p of chassisPoints) {
           const index = Math.floor(p.x / SEGMENT_WIDTH);
           if (index >= 0 && index < terrainPoints.length - 1) {
                const p1 = terrainPoints[index];
                const p2 = terrainPoints[index + 1];
                const t = (p.x - p1.x) / SEGMENT_WIDTH;
                const groundY = p1.y + t * (p2.y - p1.y);
                
                if (p.y > groundY - 5) {
                    setGameOver(true);
                    running = false;
                }
           }
      }
    };

    const draw = () => {
      // Clear
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      ctx.save();
      
      // Camera Transform
      const carX = (points[0].x + points[1].x) / 2;
      const carY = (points[0].y + points[1].y) / 2;
      
      const camX = -carX + canvas.width / 2;
      const camY = -carY + canvas.height / 2 + 100; // Offset down a bit
      
      ctx.translate(camX, camY);
      
      // Draw Terrain
      ctx.beginPath();
      ctx.moveTo(terrainPoints[0].x, terrainPoints[0].y);
      for (let i = 1; i < terrainPoints.length; i++) {
        ctx.lineTo(terrainPoints[i].x, terrainPoints[i].y);
      }
      // Close shape for fill
      if (terrainPoints.length > 0) {
        ctx.lineTo(terrainPoints[terrainPoints.length - 1].x, 1000);
        ctx.lineTo(terrainPoints[0].x, 1000);
      }
      ctx.fillStyle = '#654321';
      ctx.fill();
      ctx.strokeStyle = '#4e9a06';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Draw Car
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 2;
      
      // Draw Sticks
      ctx.beginPath();
      for (const stick of sticks) {
        ctx.moveTo(stick.p1.x, stick.p1.y);
        ctx.lineTo(stick.p2.x, stick.p2.y);
      }
      ctx.stroke();

      // Draw Wheels
      ctx.fillStyle = '#222';
      const drawWheel = (p: Point) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
          ctx.fill();
          // Draw spoke
          ctx.beginPath();
          ctx.strokeStyle = '#888';
          ctx.moveTo(p.x, p.y);
          // Rotate spoke based on x position to simulate rotation
          const angle = p.x / 10;
          ctx.lineTo(p.x + Math.cos(angle) * 10, p.y + Math.sin(angle) * 10);
          ctx.stroke();
      };
      drawWheel(points[4]);
      drawWheel(points[5]);

      // Draw Chassis Body
      ctx.fillStyle = 'red';
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      ctx.lineTo(points[1].x, points[1].y);
      ctx.lineTo(points[3].x, points[3].y);
      ctx.lineTo(points[2].x, points[2].y);
      ctx.closePath();
      ctx.fill();
      
      ctx.restore();
    };

    const loop = () => {
      if (!running) return;
      updatePhysics();
      draw();
      requestAnimationFrame(loop);
    };

    loop();

    return () => {
      running = false;
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  return (
    <div className="flex flex-col items-center justify-center gap-4 p-4 w-full">
      <div className="text-xl font-bold">Distance: {score}m</div>
      <div className="relative border-4 border-gray-800 rounded-lg overflow-hidden bg-sky-200 w-full max-w-[800px] aspect-[2/1]">
        <canvas 
            ref={canvasRef} 
            width={800} 
            height={400} 
            className="w-full h-full object-contain"
        />
        {gameOver && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 text-white z-10">
                <h2 className="text-3xl font-bold mb-4">CRASHED!</h2>
                <button 
                    onClick={() => resetGameRef.current()}
                    className="bg-red-500 hover:bg-red-600 text-white font-bold py-2 px-4 rounded cursor-pointer"
                >
                    Restart
                </button>
            </div>
        )}
      </div>
      
      {/* Controls */}
      <div className="flex gap-4 w-full max-w-[800px] justify-between">
          <button 
            className="flex-1 py-4 bg-gray-200 hover:bg-gray-300 rounded-lg text-2xl font-bold select-none active:bg-gray-400 touch-manipulation"
            onMouseDown={() => inputRef.current.left = true}
            onMouseUp={() => inputRef.current.left = false}
            onMouseLeave={() => inputRef.current.left = false}
            onTouchStart={(e) => { e.preventDefault(); inputRef.current.left = true; }}
            onTouchEnd={(e) => { e.preventDefault(); inputRef.current.left = false; }}
          >
            ⬅️ Brake / Reverse
          </button>
          
          <button 
            className="flex-1 py-4 bg-gray-200 hover:bg-gray-300 rounded-lg text-2xl font-bold select-none active:bg-gray-400 touch-manipulation"
            onMouseDown={() => inputRef.current.right = true}
            onMouseUp={() => inputRef.current.right = false}
            onMouseLeave={() => inputRef.current.right = false}
            onTouchStart={(e) => { e.preventDefault(); inputRef.current.right = true; }}
            onTouchEnd={(e) => { e.preventDefault(); inputRef.current.right = false; }}
          >
             Gas ➡️
          </button>
      </div>
      
      <div className="text-gray-600 text-sm">
        Controls: Arrow Keys or On-Screen Buttons
      </div>
    </div>
  );
};

export default HillClimbGame;
