import React, { useId } from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  className = '',
  id,
  ...props
}) => {
  const generatedId = useId();
  const inputId = id || generatedId;
  
  return (
    <div className="w-full flex flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-xs font-semibold text-stone-700 select-none">
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={`w-full px-3.5 py-2 text-sm text-[#171A2C] bg-white border rounded-lg outline-none transition-all duration-200 
          placeholder:text-[#171A2C]/40 focus:bg-white
          ${error 
            ? 'border-rose-400 focus:border-rose-500 focus:ring-1 focus:ring-rose-500' 
            : 'border-[#171A2C]/15 focus:border-[#5B3FD0] focus:ring-1 focus:ring-[#5B3FD0]'
          } 
          disabled:bg-stone-50 disabled:text-stone-400 disabled:border-stone-150
          ${className}`}
        {...props}
      />
      {error && <span className="text-xs text-rose-600">{error}</span>}
    </div>
  );
};
