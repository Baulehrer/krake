declare module "alpinejs" {
  const Alpine: { data(name: string, fn: () => object): void; start(): void; [k: string]: unknown }
  export default Alpine
}
