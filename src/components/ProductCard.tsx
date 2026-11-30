import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import type { Product } from "../interfaces/Product";
import { CLP } from "../utils/currency";
import { useCart } from "../hooks/useCart";
import { imageUrl } from "../config/api";

type Props = { product: Product };

export default function ProductCard({ product }: Props) {
  const navigate = useNavigate();
  const { add } = useCart();

  const goDetail = useCallback(() => {
    navigate(`/producto/${product.idProduct}`);
  }, [navigate, product.idProduct]);

  return (
    <div className="col-12 col-md-6 col-xl-4">
      <div className="card h-100">
        <img
          src={imageUrl(product.imagen)}
          className="card-img-top fit contain"
          alt={product.nombre}
          loading="lazy"
          onError={(e) => {
            const img = e.currentTarget;
            img.onerror = null; // corta el bucle
            img.src = "/fallback.webp";
          }}
        />

        <div className="card-body text-center d-flex flex-column">
          <h5 className="card-title">{product.nombre}</h5>
          <p className="fw-bold mb-2">{CLP.format(product.precio)}</p>

          <div className="d-grid gap-2 mt-auto">
            <button className="btn botonRosado" onClick={goDetail}>
              Ver detalle
            </button>

            <button
              className="btn btn-outline-secondary"
              onClick={() => add(product)}
            >
              Agregar al carrito
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
