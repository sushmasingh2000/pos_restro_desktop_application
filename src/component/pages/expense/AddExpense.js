import React, { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "react-query";
import { apiConnectorGet, apiConnectorPost } from "../../../utils/APIConnector";
import { endpoint } from "../../../utils/APIRoutes";
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import SearchSelect from "../../../Shared/SearchSelect";
import toast from "react-hot-toast";

const AddExpenseModal = ({ isOpen, onClose, editExpense }) => {
  const queryClient = useQueryClient();
  const isEdit = Boolean(editExpense);

  const [formData, setFormData] = useState({
    name: "",
    category: "",
    product: "",
    date: "",
    amount: "",
    payment_method: "Cash",
    desc: ""
  });

  // ================= PREFILL =================
  useEffect(() => {
    if (!isOpen) return;
    if (editExpense) {
      setFormData({
        name: editExpense.dg022_name || "",
        category: editExpense.dg022_category || "",
        product: editExpense.dg022_product || "",
        date: editExpense.dg022_date || "",
        amount: editExpense.dg022_amount || "",
        payment_method: editExpense.dg022_payment_method || "Cash",
        desc: editExpense.dg022_description || ""
      });
    } else {
      setFormData({
        name: "",
        category: "",
        product: "",
        date: "",
        amount: "",
        payment_method: "Cash",
        desc: ""
      });
    }
  }, [editExpense, isOpen]);

  // ================= GET CATEGORY =================
  const { data } = useQuery(
    ["expense_categories"],
    () => apiConnectorGet(endpoint.expense_categroy_get_api),
    { refetchOnWindowFocus: false }
  );

  const categories = data?.data?.result || [];

  // ================= GET PRODUCTS (cascading on selected category) =================
  const { data: productsData } = useQuery(
    ["expense_products_by_category", formData.category],
    () => apiConnectorGet(endpoint.expense_product_get_api, { category_id: formData.category }),
    { refetchOnWindowFocus: false, enabled: Boolean(formData.category) }
  );

  const products = formData.category ? (productsData?.data?.result || []) : [];

  // ================= ADD =================
  const addExpenseMutation = useMutation(
    () => apiConnectorPost(endpoint.expense_add_api, formData),
    {
      onSuccess: () => {
        queryClient.invalidateQueries("get_expenses");
        onClose();
      }
    }
  );

  // ================= UPDATE =================
  const updateExpenseMutation = useMutation(
    () =>
      apiConnectorPost(endpoint.expense_update_api, {
        expense_id: editExpense?.dg022_expense_id,
        ...formData
      }),
    {
      onSuccess: () => {
        queryClient.invalidateQueries("get_expenses");
        onClose();
      }
    }
  );

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === "category") {
      setFormData((prev) => ({ ...prev, category: value, product: "" }));
      return;
    }
    if (name === "product") {
      const selected = products.find(
        (p) => String(p.dg051_expense_product_id) === String(value)
      );
      setFormData((prev) => ({
        ...prev,
        product: value,
        name: selected ? selected.dg051_name : prev.name
      }));
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (addExpenseMutation.isLoading || updateExpenseMutation.isLoading) return;
    // Pehle <select required> browser khud rok deta tha — naye dropdown me ye check yahan
    if (!formData.category) return toast.error("Select a category!");
    if (!formData.product) return toast.error("Select a product!");
    isEdit ? updateExpenseMutation.mutate() : addExpenseMutation.mutate();
  };

  if (!isOpen) return null;

  const inputStyle = `w-full bg-white/10 border border-white/20 rounded-xl p-3
    placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-purple-400`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 
       " style={{background: "#0e2a47b5"}}>

      <div className="Order_Details_modal">

        {/* HEADER */}
        <div className="Order_Details_modal_header">
          <div className="flex items-center gap-3">
              <div className="modal_header_icon">🗂️</div>
              <div>
              <h2>{isEdit ? "Update Expense" : "Add Expense"}</h2>
              <p>{isEdit ? "Update the details of this expense." : "Fill in the details to add a new expense."}</p>
            </div>
          </div>
          <button onClick={onClose}>×</button>
        </div>
       

        {/* FORM */}
        <form onSubmit={handleSubmit}>
          <Row className="p-3 pt-2">
            {/* CATEGORY */}
            <Col md={6}>
              <div className="main_input">
                <label>Category <span className="text-red-500">*</span></label>
                <SearchSelect
                  value={formData.category}
                  onChange={(v) => handleChange({ target: { name: "category", value: String(v) } })}
                  placeholder="Select Category"
                  options={categories.map((cat) => ({ value: cat.dg024_expense_category_id, label: cat.dg024_name }))}
                />
              </div>
            </Col>
            {/* PRODUCT — cascades based on selected category */}
            <Col md={6}>
              <div className="main_input">
                <label>Product <span className="text-red-500">*</span></label>
                <SearchSelect
                  value={formData.product}
                  onChange={(v) => handleChange({ target: { name: "product", value: String(v) } })}
                  disabled={!formData.category}
                  placeholder={formData.category ? "Select Product" : "Select a category first"}
                  options={products.map((p) => ({ value: p.dg051_expense_product_id, label: p.dg051_name }))}
                />
              </div>
            </Col>
            <Col md={6}>
              <div className="main_input">
                  <label>Payment Method <span className="text-red-500">*</span></label>
                  <select name="payment_method" value={formData.payment_method} onChange={handleChange}>
                    <option>Cash</option>
                    <option>Online / UPI</option>
                    <option>Card</option>
                  </select>
              </div>
            </Col>

            <Col md={6}>
              <div className="main_input">
                <label>Amount <span className="text-red-500">*</span></label>
                <input type="number" name="amount" value={formData.amount} onChange={handleChange} placeholder="Amount" required />
              </div>
            </Col>
            <Col md={6}>
              <div className="main_input">
                <label>Date <span className="text-red-500">*</span></label>
                <input
                  type="date"
                  name="date"
                  value={formData.date}
                  onChange={handleChange}
                  min={!isEdit ? new Date(Date.now() - 86400000).toISOString().slice(0, 10) : undefined}
                  required
                />
              </div>
            </Col>
            <Col md={6}>
              <div className="main_input">
                <label>Description</label>
                <textarea
                  rows={1}
                  name="desc"
                  value={formData.desc}
                  onChange={handleChange}
                  placeholder="Description"
                />
              </div>
            </Col>
            </Row>
          <div className="flex justify-between gap-3 modal_footer px-3 py-3">

            <button type="button" onClick={onClose} className="cancel_btn">
             ✕ Cancel
            </button>

            <button
              type="submit"
              className="update_btn"
              disabled={addExpenseMutation.isLoading || updateExpenseMutation.isLoading}
            >
              {isEdit
                ? updateExpenseMutation.isLoading
                  ? "✓ Updating..."
                  : "✓ Update"
                : addExpenseMutation.isLoading
                  ? "✓ Saving..."
                  : "✓Save"}
            </button>

          </div>
        </form>
      </div>
    </div>
  );
};

export default AddExpenseModal;