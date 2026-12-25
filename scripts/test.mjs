import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = fileURLToPath(new URL('../node_modules/.cache/skyrun-tests/', import.meta.url));
mkdirSync(out, { recursive: true });
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--module', 'commonjs', '--target', 'es2022', '--moduleResolution', 'node', '--esModuleInterop', '--skipLibCheck', '--strict', '--lib', 'es2022,dom', '--rootDir', 'src', '--outDir', out, 'src/game/math.ts', 'src/game/LaunchOptions.ts', 'src/game/Tuning.ts', 'src/game/Smoothing.ts', 'src/hand/Delegate.ts', 'src/hand/TrackingSchedule.ts', 'src/hand/GestureDetector.ts', 'src/hand/Steering.ts', 'src/hand/PlayerLock.ts', 'src/hand/HandControl.ts', 'src/hand/TrackingTypes.ts', 'src/drone/FlightController.ts', 'src/drone/DroneCamera.ts', 'src/environment/Terrain.ts', 'src/environment/Textures.ts', 'src/gameplay/RaceCourse.ts', 'src/gameplay/RingGate.ts', 'src/gameplay/RaceState.ts', 'src/gameplay/Checkpoints.ts'], { cwd: root, stdio: 'inherit' });
execFileSync(process.execPath, ['--test', 'tests/core.test.cjs'], { cwd: root, stdio: 'inherit' });
