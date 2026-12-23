/** Message sent with the bill PDF on WhatsApp. */
export function billWhatsAppText(opts: {
  customerName?: string | null;
  isWalkin?: boolean;
  shopName?: string | null;
  invoiceNumber: string;
  total: number;
}): string {
  const amount = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(opts.total);
  const greeting = opts.customerName && !opts.isWalkin ? `Hello ${opts.customerName},` : 'Hello,';
  const shop = opts.shopName ? ` from ${opts.shopName}` : '';
  return `${greeting}\nThank you for your purchase${shop}.\nBill ${opts.invoiceNumber} — ${amount}. The PDF is attached.`;
}
