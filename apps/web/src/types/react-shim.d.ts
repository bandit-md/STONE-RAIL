// Minimal React 19 typings covering the surface this app uses.
// Replace with @types/react and @types/react-dom once they are added as dependencies.
declare module "react" {
  export type ReactNode = string | number | boolean | null | undefined | import("react/jsx-runtime").JSX.Element | ReactNode[];
  export type SetState<T> = (next: T | ((prev: T) => T)) => void;
  export function useState<T>(initial: T | (() => T)): [T, SetState<T>];
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useCallback<T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]): T;
  export function useMemo<T>(fn: () => T, deps: readonly unknown[]): T;
  export function useRef<T>(initial: T): { current: T };
  export function useId(): string;
  export const StrictMode: (props: { children?: ReactNode }) => import("react/jsx-runtime").JSX.Element;
  export const Fragment: (props: { children?: ReactNode }) => import("react/jsx-runtime").JSX.Element;
}
declare module "react-dom/client" {
  export function createRoot(el: Element): { render(node: import("react").ReactNode): void };
}
declare module "react/jsx-runtime" {
  export namespace JSX {
    interface Element { readonly __jsx: unique symbol }
    interface ElementChildrenAttribute { children: unknown }
    interface IntrinsicAttributes { key?: string | number }
    interface Target { value: string; checked: boolean }
    interface ChangeEvent { target: Target; currentTarget: Target }
    interface UiEvent { preventDefault(): void; stopPropagation(): void; button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }
    interface Props {
      children?: import("react").ReactNode;
      key?: string | number;
      ref?: { current: unknown };
      id?: string; className?: string; title?: string; role?: string; tabIndex?: number; hidden?: boolean;
      href?: string; htmlFor?: string; name?: string; placeholder?: string; autoComplete?: string;
      type?: string; value?: string | number; checked?: boolean; disabled?: boolean; required?: boolean; readOnly?: boolean;
      min?: number; max?: number; minLength?: number; maxLength?: number; rows?: number; spellCheck?: boolean;
      scope?: string; colSpan?: number;
      onClick?: (e: UiEvent) => void; onChange?: (e: ChangeEvent) => void; onSubmit?: (e: UiEvent) => void; onClose?: () => void;
      "aria-label"?: string; "aria-labelledby"?: string; "aria-current"?: "page" | undefined; "aria-live"?: "polite" | "assertive";
      "aria-pressed"?: boolean; "aria-busy"?: boolean; "aria-hidden"?: boolean; "data-testid"?: string;
    }
    interface IntrinsicElements {
      a: Props; article: Props; aside: Props; b: Props; br: Props; button: Props; code: Props; dd: Props; details: Props; dialog: Props;
      div: Props; dl: Props; dt: Props; em: Props; fieldset: Props; footer: Props; form: Props; h1: Props; h2: Props; h3: Props;
      header: Props; input: Props; label: Props; legend: Props; li: Props; main: Props; nav: Props; ol: Props; option: Props;
      p: Props; pre: Props; section: Props; select: Props; small: Props; span: Props; strong: Props; summary: Props; table: Props;
      tbody: Props; td: Props; textarea: Props; th: Props; thead: Props; tr: Props; ul: Props;
    }
  }
}
