# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=bmx7
NUCI_APP_TITLE:=NuCI app: BMX7
NUCI_APP_DEPENDS:=+bmx7 +bmx7-uci-config +bmx7-json
NUCI_APP_EXTRA_DEPENDS:=nuci-base (>=0.5.0-r3), rpcd-mod-nuci (>=0.5.0-r2)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
$(eval $(call BuildPackage,$(PKG_NAME)))
