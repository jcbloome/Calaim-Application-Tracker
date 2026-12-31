'use client';

import React from 'react';
import { PrintableFormLayout } from './PrintableFormLayout';
import { DECLARATION_OF_ELIGIBILITY_MOTHBALLED } from '@/lib/declaration-of-eligibility';

interface PrintableProgramInfoFormSpanishProps {
  applicationId?: string;
  showPrintButton?: boolean;
}

export function PrintableProgramInfoFormSpanish({
  applicationId,
  showPrintButton = true
}: PrintableProgramInfoFormSpanishProps) {
  return (
    <PrintableFormLayout
      title="Información del Programa CalAIM y Reconocimiento"
      subtitle="Apoyo Comunitario para Transiciones de Vida Asistida"
      formType="generic"
      applicationData={{ id: applicationId }}
      showPrintButton={showPrintButton}
    >
      <div className="space-y-6 text-sm print:text-xs">
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            El Papel de los Consultores de Hogares de Cuidado de Connections
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            Durante 35 años, Connections ha ayudado a familias de pago privado a encontrar hogares de cuidado. Estamos emocionados de ahora estar asociados con MCPs como proveedor de CS que ayuda con la comprensión del programa, encontrar instalaciones participantes, coordinar papeleo y evaluaciones, y enlazar con su MCP para solicitar autorización para el CS. Una vez que un miembro es colocado, también enviamos un MSW para visitar al miembro en el RCFE/ARF para controles de calidad mensuales y proporcionar coordinación de atención continua.
          </p>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Importancia del Contacto del ISP
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            El Plan de Servicio Individual (ISP) es una evaluación clínica requerida para determinar el
            nivel de atención del miembro y obtener la autorización del Plan de Atención Administrada (MCP).
            Connections necesita saber a quién contactar para revisar notas clínicas y coordinar el ISP
            (a menudo un trabajador social de SNF o coordinador de cuidados, no el médico de atención primaria).
          </p>
        </div>

        {/* Managed Care Plans We Work With */}
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Planes de Atención Administrada con los que Trabajamos
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black mb-4">
            Connections actualmente tiene contrato con <strong>Kaiser</strong> para el CS para Transiciones de Instalaciones de Vida Asistida (ALFT). Debe cambiar a Kaiser si desea trabajar con Connections.
          </p>
          <div className="grid grid-cols-1 gap-4">
            <div className="p-4 print:p-4 border print:border-black">
              <h4 className="font-semibold text-gray-900 print:text-black">Kaiser</h4>
              <p className="text-sm print:text-xs text-gray-700 print:text-black">
                Sirviendo a miembros en varios condados de California, incluyendo <strong>Los Ángeles</strong>, <strong>Sacramento</strong>, <strong>Riverside</strong>, <strong>San Bernardino</strong>, <strong>Ventura</strong>, <strong>San Diego</strong> y <strong>Orange</strong>, así como en otros condados del estado.
              </p>
            </div>
          </div>
        </div>

        {/* Switching to Kaiser */}
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Cambiar a Kaiser
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>Si está en otro plan de atención administrada de Medi-Cal y desea trabajar con Connections, necesitará cambiar.</p>
            <p>En California, los miembros inscritos en MCPs de Medi-Cal pueden cambiar de proveedor en cualquier momento. El cambio es efectivo al comienzo del próximo mes. Por ejemplo, si un miembro quiere cambiar de un MCP el 15 de enero, será inscrito en el nuevo MCP el 1 de febrero.</p>
            <p>Puede cambiar su plan de salud contactando a California Health Care Options al 1-800-430-4263 o visitando su sitio web.</p>
          </div>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Desviación de Centro de Enfermería Especializada (SNF) y Transición de Centro de Enfermería Especializada (SNF)
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>La desviación de SNF y la transición de SNF ayudan a un miembro a mudarse a vida asistida, un RCFE o ARF. La diferencia es de dónde viene el miembro.</p>
            <p><strong>Transición de SNF:</strong> La transición de SNF es para un miembro que se traslada de un centro de enfermería especializada a vida asistida. El miembro ha residido en un SNF durante al menos 60 días consecutivos. Esos días pueden combinar estancias de Medicare y Medi-Cal, incluyendo idas y vueltas entre el SNF y un hospital. Un miembro dado de alta recientemente de un SNF después de esa estancia de 60 días también se considera transición de SNF.</p>
            <p><strong>Desviación de SNF:</strong> La desviación de SNF es para un miembro que se traslada a vida asistida desde el hogar, un hospital, vida asistida u otro entorno comunitario.</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Está interesado en permanecer en la comunidad; y</li>
              <li>Puede residir de manera segura en un RCFE con apoyos y servicios apropiados y rentables; y</li>
              <li>Debe estar actualmente en un nivel de atención de SNF médicamente necesario: por ejemplo, requiere ayuda sustancial con las actividades de la vida diaria o está en riesgo de institucionalización prematura, y cumple los criterios para recibir esos servicios en un RCFE o ARF.</li>
            </ul>
            <p>Sin este apoyo, el miembro necesitaría residir en un SNF. Una estancia hospitalaria o una rehabilitación corta en un SNF se considera desviación de SNF cuando el miembro también cumple las reglas de desviación.</p>
          </div>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Requisitos de elegibilidad para la desviación de SNF
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>A partir de enero de 2027, el estado ha impuesto requisitos de elegibilidad más estrictos para la desviación de SNF.</p>
            <p className="font-semibold">Reglas más estrictas sobre los apoyos comunitarios y del hogar</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Agotamiento de IHSS: si el miembro vive en un hogar privado o vivienda subsidiada, la referencia debe documentar que los Servicios de Apoyo en el Hogar (IHSS) autorizados o disponibles no pueden cubrir de manera confiable las actividades de la vida diaria (ADL) o instrumentales (IADL), haciendo inseguro permanecer en casa.</li>
              <li>Cambio de circunstancia para residentes actuales de vida asistida: un miembro que ya vive en un RCFE o ARF no puede calificar solo por cumplir el nivel general de atención de un centro de enfermería. El equipo de atención debe documentar un nuevo cambio de circunstancia o condición médica que lo ponga en riesgo inminente de ingreso a SNF en 90 días sin fondos de ALFT.</li>
            </ul>
            <p className="font-semibold">Documentación clínica más estricta por el equipo de atención</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Sin autoafirmación del riesgo: el riesgo inminente de ingreso a SNF en 90 días no puede basarse solo en la solicitud de la familia o del miembro. Debe estar fundamentado en los expedientes médicos por el equipo de atención del miembro.</li>
              <li>Estancias cortas en un centro: un miembro en un hospital de agudos o en una rehabilitación corta posterior a la fase aguda en un SNF no se trata automáticamente como desviación. Debe cumplir cada criterio de riesgo de desviación comunitaria, como falla documentada de la atención en el hogar o deterioro funcional, para quedar fuera de la regla estándar de 60 días en SNF, según lo atestigüe el equipo de atención (por ejemplo, un médico).</li>
            </ul>
            <p>Toda solicitud de desviación de SNF debe incluir el formulario de cambio documentado de circunstancia o condición médica. Un profesional de la salud, como el médico de cabecera o una enfermera de hospicio, debe completarlo y firmarlo. Los familiares y los administradores del RCFE o ARF no pueden completarlo.</p>
          </div>
        </div>

        {/* Types of Assisted Living */}
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Tipos de Vida Asistida (RCFEs/ARFs)
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black mb-4">
            La vida asistida--también conocida como centros residenciales para adultos mayores (RCFEs) o centros residenciales para adultos (ARFs)--viene en varios tamaños, cada uno ofreciendo un ambiente diferente. Connections puede ayudarle a encontrar un entorno que mejor se adapte a sus necesidades:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-sm print:text-xs text-gray-700 print:text-black">
            <li><strong>Entornos Pequeños, Como el Hogar:</strong> Estos son típicamente hogares de 4-6 camas que proporcionan una alta proporción de personal por residente. Este ambiente ofrece atención más personalizada y una experiencia de vida más tranquila e íntima.</li>
            <li><strong>Entornos Grandes, Comunitarios:</strong> Estos son a menudo instalaciones de 100+ camas que cuentan con comodidades como comedores grupales, una amplia variedad de actividades planificadas y oportunidades sociales. El personal está disponible según sea necesario para proporcionar cuidado y apoyo.</li>
          </ul>
        </div>

        {/* Medicare vs. Medi-Cal */}
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Medicare vs. Medi-Cal
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            Medicare es un programa federal de seguro de salud principalmente para personas de 65 años o más. Medi-Cal es el programa Medicaid de California para individuos de bajos ingresos. El programa CalAIM es un beneficio de Medi-Cal.
          </p>
        </div>

        {/* Benefitscal.com */}
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Benefitscal.com
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black mb-2">
            Una ventanilla única para solicitar y revisar beneficios de Medi-Cal incluyendo posible información de participación en costos y para agregar para el miembro un representante autorizado/poder notarial.
          </p>
          <p className="text-sm print:text-xs text-gray-700 print:text-black mt-2">
            Visite <a href="https://www.benefitscal.com" target="_blank" rel="noopener noreferrer" className="text-blue-600 print:text-blue-800 hover:underline">www.benefitscal.com</a> para verificación actual de SOC y más información.
          </p>
        </div>

        {/* Individual Service Plan */}
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Plan de Servicio Individual (ISP)
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            Un Plan de Servicio Individual (ISP) es una evaluación integral realizada por el equipo clínico del Plan de Atención Administrada (MCP) para determinar las necesidades de atención del miembro y aprobarlos para el programa. La evaluación ISP es un paso crítico para obtener la autorización del MCP. El ISP se realiza en persona por un MSW/RN de Connections para administrar una herramienta para determinar el nivel de atención (la cantidad que el MCP pagará por la porción de &apos;vida asistida&apos;). El nivel escalonado es determinado por Kaiser.
          </p>
        </div>

        {/* CalAIM Turnaround Time */}
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Tiempo de Respuesta de CalAIM
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            El tiempo típico de Kaiser es de 4-8 semanas. Los casos urgentes pueden ser expeditados con documentación médica apropiada.
          </p>
        </div>

        {/* NMOHC */}
        <div className="p-4 print:p-6 bg-cyan-50 print:bg-white border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Pago de Atención No Médica Fuera del Hogar (NMOHC)
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>
              NMOHC es un complemento de pago que aumenta el cheque mensual de SSI de una persona porque vive
              en un hogar de vida asistida con licencia en lugar de un apartamento o casa.
            </p>
            <p>
              En California, si una persona vive en un RCFE, el estado reconoce que los costos son más altos
              que para alguien que vive de forma independiente.
            </p>
            <p><strong>1. Confirmar elegibilidad financiera (prueba de documentación)</strong></p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Ingresos: para 2027, el ingreso mensual &quot;contable&quot; total debe ser menor a $1,661.07.</li>
              <li>Activos: para 2027, una persona debe tener menos de $2,000 en recursos contables ($3,000 para pareja).</li>
              <li>Nota: normalmente, un auto y la vivienda principal están excluidos de este límite.</li>
            </ul>
            <p><strong>2. Verificación con Seguro Social (antes de la mudanza)</strong></p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Visite una oficina local del Seguro Social para entrevista de arreglo de vivienda.</li>
              <li>Indique que la persona planea mudarse a un RCFE con licencia.</li>
              <li>Solicite el cálculo de SSI con la tarifa NMOHC 2027.</li>
            </ul>
          </div>
        </div>

        {/* Room and Board / Assisted Living Payments */}
        <div className="p-4 print:p-6 bg-yellow-50 print:bg-white border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Pagos de &quot;Alojamiento y Comida&quot; y &quot;Vida Asistida&quot;
          </h3>
          <div className="space-y-4 text-sm print:text-xs text-gray-700 print:text-black">
            <p>
              El miembro del MCP es responsable de pagar al RCFE la porción de &apos;alojamiento y comida&apos; y el MCP es 
              responsable de pagar al RCFE la porción de &apos;vida asistida&apos;.
            </p>
            <p>
              Para miembros elegibles para SSI/SSP y el pago de Atención No Médica Fuera del Hogar 2027 (NMOHC), SSI/SSP se aumenta a $1,661.07. El miembro generalmente retiene $186 para gastos de necesidades personales y el RCFE recibe el saldo de $1,475.07 como pago por &quot;alojamiento y comida&quot;. Además, los miembros elegibles para el NMOHC pagarán al menos $1,475.07 al RCFE. Los miembros que reciben más de esta cantidad pueden pagar más por &apos;alojamiento y comida&apos; para una habitación privada o para abrir RCFEs en áreas más caras.
            </p>
            <p>
              Los miembros no elegibles para el NMOHC aún tendrán una obligación de &apos;alojamiento y comida&apos; pero la cantidad podría ser flexible dependiendo del RCFE y el nivel escalonado evaluado.
            </p>
            <p>
              Los miembros que no pueden pagar ninguna porción de alojamiento y comida generalmente no son elegibles para el CS ya que los requisitos del programa exigen un pago de &apos;alojamiento y comida&apos; del miembro (o su familia).
            </p>
            <p>
              Trabajar con CalAIM está a discreción de los RCFEs. Muchos RCFEs, especialmente en áreas más caras, muy probablemente no participarán en CalAIM. Las familias que buscan colocar miembros en áreas de bienes raíces caros deben tener la expectativa realista de que los RCFEs de CalAIM podrían estar ubicados solo en áreas más asequibles.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <h4 className="font-semibold text-gray-900 print:text-black mb-2">Con SSI/SSP y NMOHC:</h4>
                <ul className="list-disc list-inside space-y-1">
                  <li>SSI/SSP aumentado a $1,661.07</li>
                  <li>El miembro retiene $186 para necesidades personales</li>
                  <li>RCFE recibe $1,475.07 para alojamiento y comida</li>
                  <li>Pago mínimo: $1,475.07</li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-gray-900 print:text-black mb-2">Sin NMOHC:</h4>
                <ul className="list-disc list-inside space-y-1">
                  <li>Aún tienen obligación de alojamiento y comida</li>
                  <li>La cantidad puede ser flexible</li>
                  <li>Depende del RCFE y nivel de nivel</li>
                  <li>No puede pagar = generalmente no elegible</li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        {/* Share of Cost */}
        <div className="p-4 print:p-6 bg-red-50 print:bg-white border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Importante: Participación en el Costo (SOC)
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>
              Una Participación en el Costo (SOC) es como un deducible mensual para Medi-Cal. Es la cantidad de dinero que 
              puede tener que pagar cada mes hacia servicios médicos antes de que su cobertura de Medi-Cal comience a pagar.
            </p>
            <p className="font-semibold text-red-700 print:text-black">
              Los miembros no pueden aplicar para CalAIM con un SOC. Debe ser eliminado antes de ser elegible para aplicar.
            </p>
            <p>
              Para información sobre cómo eliminar la participación en el costo, visite el sitio web de California Advocates for Nursing Home 
              Reform (CANHR) en <a href="https://canhr.org/understanding-the-share-of-cost-for-medi-cal/" target="_blank" rel="noopener noreferrer" className="text-blue-600 print:text-blue-800 hover:underline">https://canhr.org/understanding-the-share-of-cost-for-medi-cal/</a> o contacte a su trabajador de caso.
            </p>
            <div className="mt-3 rounded border border-zinc-300 bg-white p-3">
              <h4 className="font-semibold text-gray-900 print:text-black">Programa para Personas con Discapacidad que Trabajan del 250% (WDP)</h4>
              <p className="mt-1">
                Para muchas personas mayores y con discapacidades, un ingreso mensual superior a <strong>$1,856</strong> para una persona, o <strong>$2,510</strong> para una pareja, genera una Participación en el Costo alta. Estos límites actuales siguen vigentes hasta que los niveles federales de pobreza de 2027 entren en vigor el 1 de abril de 2027. El Programa WDP del 250% puede eliminar ese costo.
              </p>
              <ul className="mt-2 list-disc pl-5 space-y-1">
                <li><strong>Ingreso permitido:</strong> el ingreso neto contable debe ser inferior al 250% del Nivel Federal de Pobreza, unos <strong>$3,325</strong> al mes para una persona y <strong>$4,510</strong> para una pareja, con prima mensual de $0 y SOC de $0. Estos límites de 2026 siguen vigentes hasta el 31 de marzo de 2027. DHCS aplica las cifras de pobreza de 2027 a este programa el 1 de abril de 2027. El aumento por costo de vida del Seguro Social de 2027 no se cuenta para la elegibilidad del WDP hasta esa fecha.</li>
                <li><strong>Trabajo:</strong> no se requiere un empleo de tiempo completo. No hay mínimo de horas ni de pago. El trabajo puede incluir tareas para un amigo, vecino o familiar.</li>
                <li><strong>Protección de ingresos:</strong> el ingreso por discapacidad, incluido SSDI, no se cuenta. Otros ingresos no derivados del trabajo, como una pensión, deben quedar por debajo del estándar SSI/SSP 2027 de vida independiente de <strong>$1,268.94</strong>.</li>
                <li><strong>Límite de activos:</strong> los activos contables deben ser inferiores a <strong>$130,000</strong> para una persona y <strong>$195,000</strong> para una pareja, al menos hasta el 30 de junio de 2027. Un límite menor de $21,000 / $31,000 está programado no antes del 1 de julio de 2027.</li>
              </ul>
              <p className="mt-2 font-semibold">Para cambiar de un plan con Participación en el Costo</p>
              <p>No necesita una solicitud nueva de Medi-Cal. Siga estos pasos con la oficina del condado:</p>
              <ol className="mt-1 list-decimal pl-5 space-y-1">
                <li><strong>Reúna prueba de trabajo.</strong> Basta un talón de pago, registros de trabajo por cuenta propia, o una nota firmada y fechada de un amigo, vecino o familiar que indique el trabajo realizado y cuánto le pagaron.</li>
                <li><strong>Confirme los límites de ingreso y activos de arriba.</strong> El ingreso neto contable debe quedar bajo el límite actual del 250%, otros ingresos no derivados del trabajo bajo $1,268.94, y los activos contables bajo $130,000 para una persona.</li>
                <li><strong>Contacte a su trabajador de Medi-Cal del condado.</strong> Llame, entre a BenefitsCal o visite la oficina y diga: <strong>&quot;Tengo una discapacidad, estoy trabajando y quiero que me evalúen para el Programa para Personas con Discapacidad que Trabajan del 250% para eliminar mi Participación en el Costo.&quot;</strong></li>
                <li><strong>Entregue la prueba de trabajo.</strong> Súbala por BenefitsCal, envíela por correo o llévela a la oficina del condado. Si necesita ayuda para que el condado procese el cambio, llame a la Unidad de Apoyo del Programa WDP de DHCS al (916) 445-9891.</li>
              </ol>
              <h4 className="mt-4 font-semibold text-gray-900 print:text-black">Estrategias adicionales para reducir SOC</h4>
              <div className="mt-2 space-y-3">
                <div>
                  <p className="font-semibold">1. Ajuste por &quot;ingreso excedente&quot; en alojamiento y comida</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li><strong>Límite SSI:</strong> para residentes con SSI, alojamiento y comida está limitado (aprox. $1,475.07 en 2027).</li>
                    <li><strong>Excepción no-SSI:</strong> si hay ingresos distintos a SSI, el RCFE puede cobrar monto base más cargos contractuales.</li>
                    <li><strong>Estrategia:</strong> aumentar la obligación de alojamiento/comida en el contrato (menos $186 de gastos personales) puede reducir ingresos contables.</li>
                    <li><strong>Regla práctica:</strong> pagar cerca de 90% del ingreso mensual para alojamiento/comida puede eliminar SOC; esto aplica una vez que la persona ya vive en vida asistida.</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold">2. Comprar seguro suplementario</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>Primas dentales/visión/salud pueden ser deducibles por el condado.</li>
                    <li>Verifique que primas de Medicare Parte B/D estén incluidas por el trabajador de elegibilidad. La prima de Medicare Parte B de 2027 es $209.40.</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold">3. Usar protecciones de empobrecimiento conyugal (HCBS)</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li><strong>Exclusión de ingresos del cónyuge en comunidad:</strong> el SOC se calcula con ingreso contable del cónyuge solicitante.</li>
                    <li><strong>Asignación MMMNA:</strong> si ingreso del cónyuge en comunidad es menor de <strong>$4,218</strong> (MMMNA 2027), se puede asignar ingreso para llegar a ese piso. La asignación de recursos del cónyuge en comunidad de 2027 es $168,720.</li>
                    <li><strong>Resultado SOC:</strong> al aplicar correctamente estas protecciones, el SOC suele bajar significativamente y puede llegar a $0.</li>
                  </ul>
                </div>
              </div>
              <h4 className="mt-4 font-semibold text-gray-900 print:text-black">Resumen: dónde acudir</h4>
              <ul className="mt-1 list-disc pl-5 space-y-1">
                <li><strong>Acuerdo de admisión revisado:</strong> mostrando obligación de alojamiento/comida.</li>
                <li><strong>Comprobante de seguro:</strong> documentación de primas suplementarias mensuales.</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Formularios Requeridos por Vía
          </h3>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {/* SNF Diversion Pathway */}
            <div className="p-4 print:p-4 border print:border-black">
              <h3 className="font-semibold text-gray-900 print:text-black mb-3">Vía de Desviación de SNF</h3>
              <p className="text-sm print:text-xs text-gray-700 print:text-black mb-3">
                <em>Para miembros en riesgo de colocación en SNF que quieren ir directamente a vida asistida</em>
              </p>
              <ul className="list-disc list-inside space-y-1 text-sm print:text-xs text-gray-700 print:text-black">
                <li>Formulario de Resumen del Miembro CS</li>
                {!DECLARATION_OF_ELIGIBILITY_MOTHBALLED ? <li>Declaración de Elegibilidad (firmada por PCP)</li> : null}
                <li>Lista de Medicamentos Actual</li>
                <li>Exención de POA y Liberación de Responsabilidad</li>
                <li>Formulario de Libertad de Elección</li>
                <li>Formulario de Autorización HIPAA</li>
                <li>Formulario 602 (Solicitud de Medi-Cal)</li>
                <li>Compromiso de Alojamiento y Comida (debe incluir cantidad de ingresos mensuales del Seguro Social)</li>
                <li>Comprobante de Ingresos (Carta anual de adjudicación del Seguro Social O 3 meses de estados de cuenta bancarios que muestren ingresos del Seguro Social)</li>
              </ul>
            </div>

            {/* SNF Transition Pathway */}
            <div className="p-4 print:p-4 border print:border-black">
              <h3 className="font-semibold text-gray-900 print:text-black mb-3">Vía de Transición de SNF</h3>
              <p className="text-sm print:text-xs text-gray-700 print:text-black mb-3">
                <em>Para miembros actualmente en un SNF que quieren hacer la transición a vida asistida</em>
              </p>
              <ul className="list-disc list-inside space-y-1 text-sm print:text-xs text-gray-700 print:text-black">
                <li>Formulario de Resumen del Miembro CS</li>
                {!DECLARATION_OF_ELIGIBILITY_MOTHBALLED ? <li>Declaración de Elegibilidad (firmada por PCP)</li> : null}
                <li>Documentación de Admisión a SNF</li>
                <li>Lista de Medicamentos Actual</li>
                <li>Exención de POA y Liberación de Responsabilidad</li>
                <li>Formulario de Libertad de Elección</li>
                <li>Formulario de Autorización HIPAA</li>
                <li>Formulario 602 (Solicitud de Medi-Cal)</li>
                <li>Compromiso de Alojamiento y Comida (debe incluir cantidad de ingresos mensuales del Seguro Social)</li>
                <li>Comprobante de Ingresos (Carta anual de adjudicación del Seguro Social O 3 meses de estados de cuenta bancarios que muestren ingresos del Seguro Social)</li>
              </ul>
            </div>
          </div>

          <div className="mt-4 p-3 print:p-4 border print:border-black">
            <div className="space-y-2 text-sm print:text-xs text-gray-700 print:text-black">
              <p><strong>Compromiso de Alojamiento y Comida:</strong> Este formulario explica que el miembro está obligado a pagar la porción de alojamiento y comida al RCFE. El miembro debe completar la cantidad de sus ingresos mensuales del Seguro Social en este formulario.</p>
              <p><strong>Nota:</strong> Documentos adicionales pueden ser solicitados basados en su situación específica y los requisitos del plan de atención administrada.</p>
            </div>
          </div>
        </div>
      </div>
    </PrintableFormLayout>
  );
}