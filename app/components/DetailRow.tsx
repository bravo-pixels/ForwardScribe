export function DetailRow({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className="text-sm text-gray-500 dark:text-gray-400 mt-3">
      <span className="font-bold text-gray-700 dark:text-gray-300">{label}:</span> {value}
    </div>
  );
}
