declare const __HAS_BENCHMARKS__: boolean;
declare const __HAS_API__: boolean;
declare const __HAS_VIDEO__: boolean;
/** Set up by public/theme.js before the app starts. */
interface Window {
  frostlineTheme?: {
    choice(): string;
    choose(next: string): void;
  };
}
